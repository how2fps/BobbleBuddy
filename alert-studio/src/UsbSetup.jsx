import React, { useEffect, useRef, useState } from 'react';
import { Check, Info, Unplug, Usb, X } from 'lucide-react';
import { openBuddy } from './buddySerial.js';

const unsupported = 'USB needs a desktop browser with Web Serial, such as Chrome or Edge. Open the site directly if you’re in an embedded preview.';
const portUnavailable = 'Could not open the USB port. Close Arduino Serial Monitor and disconnect Buddy in any other browser tab, then try again.';

export default function UsbSetup({ dialogRef, patterns }) {
  const [connected, setConnected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const connection = useRef(null);

  useEffect(() => () => {
    const device = connection.current;
    connection.current = null;
    if (device) void device.close().catch(() => {});
  }, []);

  async function connect() {
    if (!navigator.serial) return;
    setBusy(true);
    setNotice({ text: 'Choose Buddy’s USB serial port in the browser picker.' });
    let device;
    try {
      const port = await navigator.serial.requestPort();
      setNotice({ text: 'Checking for DeskBuddy firmware on the selected port…' });
      device = await openBuddy(port, () => {
        connection.current = null;
        setConnected(false);
        setNotice({ text: 'Bobble Buddy disconnected.' });
      });
      const config = await device.identify();
      if (config !== 'default' && !/^\d{15}$/.test(config)) {
        throw new Error('The selected device returned an unsupported settings format.');
      }
      connection.current = device;
      setConnected(true);
      setNotice({ ok: true, text: config === 'default' ?
        'Connected. Buddy is using its factory patterns.' :
        'Connected. Buddy has a saved profile. Sending will replace it.' });
    } catch (error) {
      if (device) await device.close().catch(() => {});
      if (error.name === 'NotFoundError') {
        setNotice({ text: 'No USB port selected. Plug in Buddy with a data cable, then choose its port in the browser picker.' });
      } else if (error.message.includes('did not reply')) {
        setNotice({ error: true, text: 'The board did not identify itself as Buddy. Select the right port and make sure the updated firmware is flashed.' });
      } else if (error.name === 'NetworkError' || error.name === 'InvalidStateError') {
        setNotice({ error: true, text: portUnavailable });
      } else if (error.name === 'SecurityError') {
        setNotice({ error: true, text: unsupported });
      } else {
        setNotice({ error: true, text: error.message });
      }
    } finally {
      setBusy(false);
    }
  }

  async function disconnect() {
    setBusy(true);
    const device = connection.current;
    connection.current = null;
    setConnected(false);
    try { await device?.close(); } catch { /* It may already have been unplugged. */ }
    setNotice({ text: 'Disconnected.' });
    setBusy(false);
  }

  async function send() {
    if (!connection.current) return;
    setBusy(true);
    setNotice({ text: 'Waiting for Buddy to confirm the flash write…' });
    try {
      await connection.current.save(patterns);
      setNotice({ ok: true, text: 'Saved to Buddy and active now. Buddy keeps these settings if it loses power.' });
    } catch (error) {
      setNotice({ error: true, text: error.message });
    } finally {
      setBusy(false);
    }
  }

  const supported = Boolean(navigator.serial);
  return (
    <dialog ref={dialogRef} aria-labelledby="hardware-title">
      <div className="dialog-heading"><div className="panel-icon lavender"><Usb size={19} /></div>
        <button className="icon-button" type="button" aria-label="Close hardware setup" onClick={() => dialogRef.current.close()}><X size={20} /></button>
      </div>
      <h2 id="hardware-title">Send settings over USB</h2>
      <p>{connected ? 'Send your current alert patterns to Buddy.' :
        'Plug in Buddy with a USB data cable and close Arduino Serial Monitor.'}</p>
      {!supported && <div className="result" role="status"><Info size={17} /><span>{unsupported}</span></div>}
      <div className="usb-actions">
        {connected ? <>
          <button type="button" className="quiet export" onClick={disconnect} disabled={busy}><Unplug size={16} /> Disconnect</button>
          <button type="button" className="primary" onClick={send} disabled={busy}><Usb size={16} /> Send settings to Buddy</button>
        </> : <button type="button" className="primary" onClick={connect} disabled={busy || !supported}><Usb size={16} /> {busy ? 'Connecting…' : 'Connect Buddy'}</button>}
      </div>
      {notice && <div className={`result ${notice.ok ? 'result-success' : notice.error ? 'result-error' : ''}`} role="status">
        {notice.ok ? <Check size={17} /> : <Info size={17} />}<span>{notice.text}</span>
      </div>}
    </dialog>
  );
}
