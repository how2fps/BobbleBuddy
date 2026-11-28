# DeskBuddy

Buddy's ESP32-S3 receives Knock, Parcel Left, and Appliance alerts over ESP-NOW. With factory settings, Knock gives a steady blue light and repeats two nods every four seconds. Parcel Left gives a slow blue blink with the head still. Appliance gives a fast green blink and continuous bobbling. Each alert continues while powered until you acknowledge it. Buddy remembers one waiting alert of each type and presents them in arrival order.

## Set custom patterns over USB

1. Upload `DeskBuddy.ino` from this folder, with `AlertSettings.h` beside it, using Arduino IDE and the **ESP32S3 Dev Module** board. Enable **USB CDC On Boot** when using native USB.
2. Connect Buddy with a USB data cable, close Serial Monitor, and open Alert Studio in desktop Chrome or Edge.
3. Choose **Send over USB → Connect Buddy**, select the ESP32 serial port, and click **Send settings to Buddy**. Wait for **Saved to Buddy** before unplugging.

The sketch saves all three custom patterns as one profile in ESP32 flash. It reloads that profile on startup. A missing or invalid profile uses the factory patterns above. Configured nods repeat every four seconds until acknowledged. The blue and green channels support steady light, a slow pulse, adjustable brightness, or off. The doorbell firmware and serial test shortcuts continue to work.

## Hardware

For Buddy, use an ESP32 with a USB data cable, a breadboard, jumper wires, and either two ordinary LEDs (blue and green) or one RGB module with individually labeled `B` and `G` pins. Prepare two 330 Ω resistors for bare LEDs or an RGB module whose onboard resistors you haven't verified. The door unit adds a spare ESP32 and two plain pushbuttons. The kit's button module can substitute for a plain button only if its pinout supports an active-low input on 3.3 V.

| Buddy's ESP32-S3 connection | Pin |
| --- | --- |
| Green LED | GPIO5 |
| Blue LED | GPIO6 |
| Servo signal | GPIO4 |
| Joystick SW | GPIO9 |
| Joystick VRx and VRy | GPIO1 and GPIO2 |

1. For two bare LEDs, connect each GPIO through its own 330 Ω resistor to the corresponding LED's long leg. Connect both short legs to GND. For an RGB module, connect `G` and `B` to the corresponding GPIOs through one resistor each if needed, and leave `R` empty. A common-cathode module has its common pin at GND. A common-anode module has its common pin at 3V3 and requires `COMMON_ANODE = true` in the sketch. Check the markings before powering it.
2. Open `DeskBuddy.ino` in Arduino IDE. Select **ESP32S3 Dev Module** and the port currently shown under **Tools → Port**, then upload. In Serial Monitor at **115200 baud**, send `B` to test Knock, `P` to test Parcel Left, or `A` to test Appliance. Send `C` or use the joystick to clear the active alert.

### Optional 9 g servo

The sketch is set up for a standard **positional** 9 g micro servo such as an SG90. A continuous-rotation model requires different control. Check the servo's label and wire assignments first. With both supplies off, connect:

| Servo wire (typical color) | Connect to |
| --- | --- |
| Power (red) | Positive terminal of a separate regulated 5 V supply that meets the servo's current rating |
| Ground (brown or black) | Servo supply ground and ESP32 `GND` |
| Signal (orange or yellow) | The servo signal GPIO from the table above |

The ESP32 stays powered by USB. Connect the two grounds and keep the supplies' positive terminals separate. Test with the servo horn free of cardboard. The horn centers on startup, repeats two nods for Knock, and bobbles continuously for Appliance. Once you know which way it moves, secure the servo body inside Buddy and attach a light paper or foam head to the horn, clear of the enclosure. Turn both supplies off before changing the wiring or attaching the head.

### HW-504 acknowledge button

On Buddy's ESP32-S3, wire the joystick's `SW` to `GPIO9` and its `GND` to Buddy's ground. The sketch enables the ESP32's internal pull-up. Press the joystick straight down to clear the current alert. If another alert is waiting, Buddy shows it next. You can also send `C` in Serial Monitor to acknowledge without the joystick.

Movement acknowledgement is enabled by default. Wire `VRx` to `GPIO1`, `VRy` to `GPIO2`, and the joystick's power pin to `3V3`. Use `3V3` even if the standard HW-504 header labels that pin `+5V`, so the axis voltages stay at ESP32 levels. Leave the stick centered on boot so Buddy can measure its resting position. A tilt in any direction acknowledges once. Return the stick to center before tilting again. For click-only use, set `ENABLE_JOYSTICK_MOVEMENT = false` and leave the axes and joystick power pin empty.

## Wireless doorbell

1. Upload `DeskBuddy.ino` to Buddy and send `M` in Serial Monitor at **115200 baud**. Copy the six-byte address printed after `Buddy MAC`. On the S3 native USB port, enable **USB CDC On Boot** if Serial Monitor is blank, then upload again.
2. On the spare board, connect the Knock button between `GPIO4` and `GND`, and Parcel Left between `GPIO5` and `GND`. For an ESP32-C6, use `GPIO18` and `GPIO19` instead. Both buttons can share ground. The sketch uses internal pull-ups. For four-leg buttons, place each across the breadboard center gap and use diagonally opposite legs.
3. Open `../Doorbell/Doorbell.ino`, put Buddy's MAC bytes into `BUDDY_MAC`, choose the board and port for the spare ESP32, and upload. For example, `AA:BB:CC:DD:EE:FF` becomes `{0xAA, 0xBB, 0xCC, 0xDD, 0xEE, 0xFF}`.
4. Power both boards and test each button. Knock should show steady blue and repeat two nods every four seconds. Parcel Left should blink blue slowly with the head still. Click or tilt the HW-504 between tests to clear each alert. Both sketches use ESP-NOW channel 6. An appliance sender can use the same channel and Buddy MAC with the packet `DeskBuddy:appliance:v1`, including its terminating null byte.

## Earlier camera prototype

This optional prototype uses the earlier Nearby firmware that accepts `G`. The current Appliance firmware uses `A` for its green alert.

In PowerShell, open the `DeskBuddy` directory and use native Windows Python. This laptop has it at `C:\Users\heart\AppData\Local\Programs\Python\Python312\python.exe`. Substitute `python` if that command already points to your native Windows installation.

```powershell
$deskPython = 'C:\Users\heart\AppData\Local\Programs\Python\Python312\python.exe'
& $deskPython -m venv .venv
& .\.venv\Scripts\python.exe -m pip install -r requirements.txt
& .\.venv\Scripts\python.exe deskbuddy.py --port COM6
```

Substitute the current port if it differs from COM6. For an ESP32 using its native USB connector, enable **Tools → USB CDC On Boot** if your board offers it, then upload again and check the port. This enables the USB sketch connection used by the laptop.

Aim the camera so the full body of a waiting person fits in the marked area and the person at the desk stays outside it. Move a chair, walk through the area, then pause there for at least two seconds. Only the last test should send a green alert. The detector works best with the whole person visible in good light. Frames are processed locally in memory and are never saved. Press `Q` to stop the camera, `B` to test blue or `G` to test green while the preview has focus.

- `--camera 1` selects a second camera.
- `--preview-only` runs the camera without a connected ESP32.
- `--test green` or `--test blue` checks the serial connection and selected light with the camera off.

