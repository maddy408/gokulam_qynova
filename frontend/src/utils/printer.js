import { buildThermalEscPos } from './receipt.js';

const STORAGE_KEY = 'gokulam_printer_settings';

export const DEFAULT_PRINTER_SETTINGS = {
  printMode: 'standard', // 'standard' | 'thermal'
  paperSize: '80mm', // '58mm' | '80mm'
  connectionType: 'browser', // 'browser' | 'serial' | 'webusb' | 'network'
  baudRate: 9600,
  networkHost: '',
  networkPort: 9100,
  bridgeUrl: '',
  deviceLabel: ''
};

let activeSerialPort = null;
let activeUsbDevice = null;

export function getPrinterSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PRINTER_SETTINGS };
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_PRINTER_SETTINGS,
      ...parsed,
      printMode: parsed.printMode === 'thermal' ? 'thermal' : 'standard',
      paperSize: parsed.paperSize === '58mm' ? '58mm' : '80mm',
      connectionType: ['browser', 'serial', 'webusb', 'network'].includes(parsed.connectionType)
        ? parsed.connectionType
        : 'browser',
      baudRate: parseInt(parsed.baudRate, 10) || 9600,
      networkPort: parseInt(parsed.networkPort, 10) || 9100
    };
  } catch {
    return { ...DEFAULT_PRINTER_SETTINGS };
  }
}

export function savePrinterSettings(settings) {
  const normalized = {
    ...DEFAULT_PRINTER_SETTINGS,
    ...settings
  };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
  return normalized;
}

export function getPrinterCapabilities() {
  return {
    serial: typeof navigator !== 'undefined' && 'serial' in navigator,
    webusb: typeof navigator !== 'undefined' && 'usb' in navigator
  };
}

export async function connectSerialPrinter(baudRate = 9600) {
  if (!('serial' in navigator)) {
    throw new Error('Web Serial is not supported in this browser. Use Chrome/Edge or Browser Driver mode.');
  }
  const port = await navigator.serial.requestPort();
  if (!port.readable && !port.writable) {
    await port.open({ baudRate: parseInt(baudRate, 10) || 9600 });
  }
  activeSerialPort = port;
  const info = port.getInfo ? port.getInfo() : {};
  const label = info.usbVendorId
    ? `USB Serial (VID:${info.usbVendorId.toString(16)} PID:${(info.usbProductId || 0).toString(16)})`
    : 'Serial Printer Connected';
  return { port, label };
}

export async function connectUsbPrinter() {
  if (!('usb' in navigator)) {
    throw new Error('WebUSB is not supported in this browser. Use Chrome/Edge or Browser Driver mode.');
  }
  const device = await navigator.usb.requestDevice({ filters: [] });
  await device.open();
  if (device.configuration === null && device.configurations.length > 0) {
    await device.selectConfiguration(device.configurations[0].configurationValue);
  }
  const iface = device.configuration?.interfaces?.[0];
  if (iface) {
    await device.claimInterface(iface.interfaceNumber);
  }
  activeUsbDevice = device;
  const label = [device.manufacturerName, device.productName].filter(Boolean).join(' ') || 'USB Thermal Printer';
  return { device, label };
}

async function sendEscPosViaSerial(bytes, baudRate) {
  if (!('serial' in navigator)) {
    throw new Error('Web Serial is not supported in this browser.');
  }
  let port = activeSerialPort;
  if (!port) {
    const ports = await navigator.serial.getPorts();
    port = ports[0] || null;
  }
  if (!port) {
    const connected = await connectSerialPrinter(baudRate);
    port = connected.port;
  } else if (!port.writable) {
    await port.open({ baudRate: parseInt(baudRate, 10) || 9600 });
  }
  activeSerialPort = port;
  const writer = port.writable.getWriter();
  try {
    await writer.write(bytes);
  } finally {
    writer.releaseLock();
  }
}

async function sendEscPosViaUsb(bytes) {
  if (!('usb' in navigator)) {
    throw new Error('WebUSB is not supported in this browser.');
  }
  let device = activeUsbDevice;
  if (!device) {
    const devices = await navigator.usb.getDevices();
    device = devices[0] || null;
  }
  if (!device) {
    const connected = await connectUsbPrinter();
    device = connected.device;
  } else if (!device.opened) {
    await device.open();
    if (device.configuration === null && device.configurations.length > 0) {
      await device.selectConfiguration(device.configurations[0].configurationValue);
    }
    const iface = device.configuration?.interfaces?.[0];
    if (iface) await device.claimInterface(iface.interfaceNumber);
  }
  activeUsbDevice = device;

  const iface = device.configuration?.interfaces?.[0];
  const alt = iface?.alternates?.[0];
  const outEndpoint = alt?.endpoints?.find((e) => e.direction === 'out');
  if (!outEndpoint) {
    throw new Error('No writable USB endpoint found on printer.');
  }
  await device.transferOut(outEndpoint.endpointNumber, bytes);
}

async function sendEscPosViaNetwork(bytes, settings) {
  const endpoint = (settings.bridgeUrl || '').trim()
    || (settings.networkHost ? `http://${settings.networkHost.trim()}:${settings.networkPort || 9100}/print` : '');
  if (!endpoint) {
    throw new Error('Network printer host or local print bridge URL is not configured.');
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      host: settings.networkHost || undefined,
      port: settings.networkPort || 9100,
      paperSize: settings.paperSize || '80mm',
      escposBase64: btoa(binary)
    })
  });
  if (!response.ok) {
    throw new Error(`Network print failed (${response.status})`);
  }
}

/**
 * Prints a receipt using either the browser iframe (standard or thermal OS driver)
 * or direct ESC/POS thermal connection (Serial, WebUSB, Network bridge).
 */
export async function printReceipt({
  iframeEl,
  receipt,
  lang = 'ta',
  perCustomer = false,
  printMode,
  paperSize,
  settings
}) {
  const cfg = settings || getPrinterSettings();
  const mode = printMode || cfg.printMode;
  const size = paperSize || cfg.paperSize;

  if (mode !== 'thermal' || cfg.connectionType === 'browser') {
    if (!iframeEl || !iframeEl.contentWindow) {
      throw new Error('Receipt preview frame is not ready.');
    }
    iframeEl.contentWindow.focus();
    iframeEl.contentWindow.print();
    return { method: 'browser' };
  }

  const escposBytes = buildThermalEscPos(receipt, {
    lang,
    perCustomer,
    paperSize: size
  });

  if (cfg.connectionType === 'serial') {
    await sendEscPosViaSerial(escposBytes, cfg.baudRate);
    return { method: 'serial' };
  }
  if (cfg.connectionType === 'webusb') {
    await sendEscPosViaUsb(escposBytes);
    return { method: 'webusb' };
  }
  if (cfg.connectionType === 'network') {
    await sendEscPosViaNetwork(escposBytes, cfg);
    return { method: 'network' };
  }

  throw new Error(`Unsupported connection type: ${cfg.connectionType}`);
}
