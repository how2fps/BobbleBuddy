# Bobble Buddy Alert Studio

A React site for designing, previewing, and sending visual alert patterns. The localhost edition uses Qwen3-4B-Instruct-2507 through llama.cpp. All inference runs on your computer without an AI account or API key.

```sh
npm ci
npm run dev
```

Open the local URL Vite prints in desktop Chrome or Edge. With the model running, describe what’s hard to notice and choose **Design all three alerts**. Preview the three cues together, select any you want to change, and describe what felt too similar. Revisions preserve unselected cues. **Apply this alert set** saves the set to your browser. Use **Quick alert edit** for a change to one setting or adjust the individual patterns by hand.

Use the placement advisor to find a spot near an audible timer in your to-do list. The appliance node reacts to sound spikes, so test the actual beep from the suggested spot. Each alert has manual settings and can be exported as JSON. Browser edits only reach the device when you send them over USB.

### Local model on this Windows laptop

If the model server is stopped, run `npm run ai:windows` in a separate terminal. It listens on `127.0.0.1:4272`. The Vite server forwards alert-design and placement requests to it. Manual settings, previews and USB work while the model is offline.

The startup script expects the Windows Vulkan build of [llama.cpp b12835](https://github.com/ggml-org/llama.cpp/releases/tag/b12835) and the [Q4_K_M model](https://huggingface.co/unsloth/Qwen3-4B-Instruct-2507-GGUF) under `%LOCALAPPDATA%\BobbleBuddy\model`. Model weights only need to be downloaded once. The free-model change is for localhost.

## Applying settings to the physical Buddy

1. In Arduino IDE, upload the adjacent [DeskBuddy sketch](../DeskBuddy/DeskBuddy.ino) to the ESP32-S3 once. Keep `AlertSettings.h` in the same folder. If you use the native USB port, enable **Tools → USB CDC On Boot** before uploading. Close Arduino Serial Monitor and any other serial app.
2. With the ESP32 connected via a USB data cable, click **Send over USB → Connect Buddy** and select its serial port in the browser.
3. Click **Send settings to Buddy** and wait for **Saved to Buddy**. The board validates the settings, saves them in flash, and reloads them at startup.
4. To verify persistence, unplug and reconnect power, then test the Knock or Parcel button. You can also reconnect to the website to check that the board reports a saved profile.

Only the wired blue and green LED channels are available. The **Blue + green** option lights both. Any saved simulator colors from the earlier version are mapped to those channels. Use Chrome or Edge on a desktop for USB. The website can preview any pattern without a connected device.
