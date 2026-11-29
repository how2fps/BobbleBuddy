# BobbleBuddy

BobbleBuddy helps Deaf and hard-of-hearing people notice visitors, deliveries, and appliance sounds from their desk. Its heart light and moving head show which event happened, and the alert stays active until acknowledged. Alert Studio lets users describe a cue in plain language, preview it, and choose whether to send it to their Buddy.

**WTH 2026 · Human-Centered Intelligence · Equity**

[View the WTH 2026 presentation slides (PDF)](WTH%202026%20Slides.pdf)

## How the pieces work together

```mermaid
flowchart LR
    Doorbell["Doorbell ESP32"] -->|"Knock or Parcel Left · ESP-NOW"| Buddy["DeskBuddy ESP32-S3"]
    Sound["Appliance sound node"] -->|"Sound spike · ESP-NOW"| Buddy
    Studio["Alert Studio in your browser"] -->|"Optional pattern settings · USB"| Buddy
    Buddy --> Output["Heart LED and moving head"]
    Joystick["Joystick"] -->|"Acknowledge"| Buddy
```

| Piece | What it does | DeskBuddy factory cue |
| --- | --- | --- |
| [Doorbell](Doorbell/Doorbell.ino) | A visitor presses **Knock**, or a courier presses **Parcel Left** after dropping off a package. | **Knock:** steady blue and two repeating nods. **Parcel Left:** slow blue blink, head still. |
| [Appliance sound node](Appliance/soundnode/soundnode.ino) | A microphone near an appliance or timer measures the room's baseline at startup. A loud spike above that baseline sends an appliance alert. | Fast green blink and continuous bobbling. |
| [DeskBuddy](DeskBuddy/README.md) | Receives both senders on ESP-NOW channel 6 and drives the LED and servo. Click or tilt the joystick to acknowledge an alert and show the next one in the queue. | Plays the cue for the active event until you acknowledge it. |

For a hardware demo, upload [DeskBuddy](DeskBuddy/DeskBuddy.ino) to the ESP32-S3 and send `M` in Arduino Serial Monitor at **115200 baud**. Put the printed Buddy MAC into `BUDDY_MAC` in both sender sketches before uploading them to their ESP32 boards. The doorbell uses two buttons. The sound node reads the sound module's analog output (`AO`) on `GPIO4`. See the [DeskBuddy wiring guide](DeskBuddy/README.md#hardware) for the receiver and doorbell connections.

Try **Knock**, press **Parcel Left** while the first alert is still active, then acknowledge to show the queued parcel cue. Clear it and make a sound near the appliance node after it finishes calibrating. You can also demonstrate each receiver cue over Serial Monitor with `B` (Knock), `P` (Parcel Left), `A` (Appliance), and `C` (clear).

The [CAD folder](CAD/) includes the [editable Rhino model](CAD/WTH_CODYBARAS.3dm) and the [sliced plate 5 print file](CAD/plate_5.gcode.3mf).

## Run Alert Studio

With Node.js and npm installed, run this from the repository root:

```sh
cd alert-studio
npm ci
npm run dev
```

Open the local URL printed by Vite in desktop Chrome or Edge. You can edit patterns and preview them on the virtual Buddy right away. The simulator works without a connected board or model server.

For AI suggestions on Windows, set up the [local llama.cpp and Qwen files](alert-studio/README.md#local-model-on-this-windows-laptop), then run `npm run ai:windows` from `alert-studio` in a second terminal. The Qwen model runs locally and needs no AI account or API key.

### Judge demo

1. Explain the problem with a specific scenario. A courier needs a signature, but someone working at their desk may miss the knock. Light color alone may also be hard to distinguish.
2. In Alert Studio, choose **Use an example** and **Design all three alerts**. Show the explanation and choose **Preview all three**. Check whether you can tell the cues apart by light rhythm and nod count without using color.
3. Select the timer cue and ask Buddy to change what makes it feel too similar to the visitor. Preview the revision and check that only the selected cue changed. Choose **Apply this alert set** once it works for you.
4. To show how the same sound node can be reused, give the placement advisor a short to-do list. Ask it to pick one task with an audible timer and suggest a spot to test.

To try the same cue on the physical Buddy, use the [USB setup steps](alert-studio/README.md#applying-settings-to-the-physical-buddy). Connect the flashed ESP32-S3 with a data cable, close Arduino Serial Monitor, then choose **Send over USB → Connect Buddy → Send settings to Buddy**. Wait for **Saved to Buddy** before disconnecting. Buddy saves the profile in flash and reloads it at startup.
