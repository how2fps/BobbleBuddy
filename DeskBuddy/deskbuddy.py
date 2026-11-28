import argparse
from contextlib import nullcontext
from time import monotonic, sleep


class PresenceAlert:
    """Send one alert per visit after a person has lingered in view."""

    def __init__(self, dwell):
        self.dwell = dwell
        self.first_seen = None
        self.last_seen = None
        self.alerted = False

    def observe(self, present, now):
        if self.last_seen is not None and now - self.last_seen > 0.8:
            self.first_seen = self.last_seen = None
            self.alerted = False
        if not present:
            return False
        if self.first_seen is None:
            self.first_seen = now
        self.last_seen = now
        if not self.alerted and now - self.first_seen >= self.dwell:
            self.alerted = True
            return True
        return False


def send_alert(port, command):
    if port is not None:
        port.write(command)
    print("Blue: doorbell" if command == b"B" else "Green: someone nearby", flush=True)


def watch_camera(port, camera_index, dwell):
    import cv2

    camera = cv2.VideoCapture(camera_index)
    if not camera.isOpened():
        camera.release()
        raise RuntimeError(f"Could not open camera {camera_index}. Check camera permissions or try --camera 1.")
    window = "DeskBuddy camera setup"
    camera.set(cv2.CAP_PROP_FRAME_WIDTH, 640)
    camera.set(cv2.CAP_PROP_FRAME_HEIGHT, 480)
    detector = cv2.HOGDescriptor()
    detector.setSVMDetector(cv2.HOGDescriptor_getDefaultPeopleDetector())
    visit = PresenceAlert(dwell)
    previous = None
    check_until = next_check = 0.0
    status = "Waiting for motion"
    cv2.namedWindow(window)
    print("Aim the camera so a waiting person's full body fits in the marked area. Q quits, B/G test lights.")
    try:
        while True:
            ok, frame = camera.read()
            if not ok:
                raise RuntimeError("The camera stopped returning frames.")
            height, width = frame.shape[:2]
            if width > 640:
                frame = cv2.resize(frame, (640, max(1, round(height * 640 / width))))
                height, width = frame.shape[:2]
            x1, x2 = int(width * 0.25), int(width * 0.75)
            y1, y2 = int(height * 0.05), int(height * 0.95)
            zone = frame[y1:y2, x1:x2]
            gray = cv2.cvtColor(cv2.resize(zone, (80, 80)), cv2.COLOR_BGR2GRAY)
            gray = cv2.GaussianBlur(gray, (5, 5), 0)
            now = monotonic()
            if previous is not None:
                change = cv2.absdiff(previous, gray)
                _, changed_pixels = cv2.threshold(change, 18, 255, cv2.THRESH_BINARY)
                if cv2.countNonZero(changed_pixels) > 160:
                    check_until = now + dwell + 3.0
            previous = gray

            if now >= next_check and (now < check_until or visit.last_seen is not None):
                next_check = now + 0.25
                boxes, _ = detector.detectMultiScale(frame, winStride=(8, 8), padding=(8, 8), scale=1.08)
                present = any(x1 <= x + w / 2 <= x2 and y1 <= y + h / 2 <= y2 for x, y, w, h in boxes)
                if visit.observe(present, monotonic()):
                    send_alert(port, b"G")
                status = "Person in area" if present else "Checking for a person"
                if visit.alerted:
                    status = "Nearby alert sent"
            elif now >= check_until and visit.last_seen is None:
                status = "Waiting for motion"

            color = (75, 230, 85) if visit.alerted else (0, 210, 255)
            cv2.rectangle(frame, (x1, y1), (x2, y2), color, 2)
            cv2.rectangle(frame, (0, 0), (width, 34), (25, 25, 25), -1)
            cv2.putText(frame, status, (12, 23), cv2.FONT_HERSHEY_SIMPLEX, 0.65, (255, 255, 255), 1, cv2.LINE_AA)
            cv2.imshow(window, frame)
            key = cv2.waitKey(1) & 0xFF
            if key in (ord("q"), 27) or cv2.getWindowProperty(window, cv2.WND_PROP_VISIBLE) < 1:
                break
            test_command = {ord("b"): b"B", ord("g"): b"G"}.get(key)
            if test_command:
                send_alert(port, test_command)
    finally:
        camera.release()
        cv2.destroyAllWindows()


def main():
    parser = argparse.ArgumentParser(description="DeskBuddy alerts using a local webcam and an ESP32 over USB.")
    parser.add_argument("--port", default="COM6", help="Arduino IDE port for the ESP32 (default COM6)")
    parser.add_argument("--camera", type=int, default=0, help="camera index (default 0)")
    parser.add_argument("--dwell", type=float, default=2.0, help="seconds in the marked area before a green alert")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--test", choices=("blue", "green"), help="send a single light command without opening the camera")
    mode.add_argument("--preview-only", action="store_true", help="run the camera without connecting an ESP32")
    args = parser.parse_args()
    if not 0.5 <= args.dwell <= 30:
        parser.error("--dwell must be between 0.5 and 30 seconds")

    try:
        connection = nullcontext()
        if not args.preview_only:
            import serial

            connection = serial.Serial(args.port, 115200, write_timeout=1)
        with connection as port:
            if port is not None:
                sleep(1.5)  # Some ESP32 boards reboot when the port opens.
            if args.test:
                send_alert(port, b"B" if args.test == "blue" else b"G")
            else:
                watch_camera(port, args.camera, args.dwell)
    except ImportError:
        parser.exit(1, "Install the dependencies with: python -m pip install -r requirements.txt\n")
    except (OSError, RuntimeError) as error:
        parser.exit(1, f"{error}\nIf the serial port is busy, close Arduino Serial Monitor.\n")
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
