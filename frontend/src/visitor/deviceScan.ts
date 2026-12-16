/**
 * Reads real hardware facts about the device that runs this browser.
 *
 * Browsers expose only a part of the machine: core count, approximate memory,
 * the graphics adapter string, display, battery, storage quota and network
 * hints. Every value below comes from a live browser API on the visitor's own
 * machine. A value that the browser hides stays "Not available" — it is never
 * estimated or copied from the shared computer.
 */

export interface DeviceFact {
  label: string;
  value: string;
  note?: string;
}

export interface DeviceGroup {
  key: 'cpu' | 'ram' | 'gpu' | 'storage' | 'battery' | 'network' | 'display' | 'system';
  title: string;
  tagline: string;
  color: string;
  facts: DeviceFact[];
}

export interface DeviceScan {
  scannedAt: number;
  groups: DeviceGroup[];
  limitations: string[];
}

type NavigatorInfo = Navigator & {
  deviceMemory?: number;
  hardwareConcurrency?: number;
  connection?: {
    type?: string;
    effectiveType?: string;
    downlink?: number;
    rtt?: number;
    saveData?: boolean;
  };
  getBattery?: () => Promise<{ level?: number; charging?: boolean }>;
  userAgentData?: {
    brands?: { brand: string; version: string }[];
    mobile?: boolean;
    platform?: string;
    getHighEntropyValues?: (hints: string[]) => Promise<Record<string, any>>;
  };
};

const NOT_AVAILABLE = 'Not available in this browser';

function text(value: unknown): string {
  if (value === null || value === undefined || value === '') return NOT_AVAILABLE;
  return String(value);
}

function formatGb(value: number): string {
  return `${value} GB`;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return NOT_AVAILABLE;
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(value >= 100 || unit === 0 ? 0 : 1)} ${units[unit]}`;
}

function gpuInfo(): { vendor: string; renderer: string; api: string; maxTexture: number | null; masked: boolean } {
  try {
    const canvas = document.createElement('canvas');
    const gl = (canvas.getContext('webgl2') || canvas.getContext('webgl')) as WebGLRenderingContext | null;
    if (!gl) {
      return { vendor: NOT_AVAILABLE, renderer: NOT_AVAILABLE, api: NOT_AVAILABLE, maxTexture: null, masked: false };
    }
    const debug = gl.getExtension('WEBGL_debug_renderer_info') as { UNMASKED_VENDOR_WEBGL: number; UNMASKED_RENDERER_WEBGL: number } | null;
    const masked = !debug;
    const vendor = String(gl.getParameter(debug ? debug.UNMASKED_VENDOR_WEBGL : gl.VENDOR) || '');
    const renderer = String(gl.getParameter(debug ? debug.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || '');
    const isWebgl2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
    const maxTexture = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE));
    return {
      vendor: vendor || NOT_AVAILABLE,
      renderer: renderer || NOT_AVAILABLE,
      api: isWebgl2 ? 'WebGL 2.0' : 'WebGL 1.0',
      maxTexture: Number.isFinite(maxTexture) ? maxTexture : null,
      masked,
    };
  } catch {
    return { vendor: NOT_AVAILABLE, renderer: NOT_AVAILABLE, api: NOT_AVAILABLE, maxTexture: null, masked: false };
  }
}

/** Measures the display refresh rate from real frame timestamps. */
function measureRefreshRate(): Promise<number | null> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame !== 'function') {
      resolve(null);
      return;
    }
    const deltas: number[] = [];
    let last = performance.now();
    let frames = 0;
    const tick = (now: number) => {
      const delta = now - last;
      last = now;
      if (frames > 1 && delta > 0 && delta < 200) deltas.push(delta);
      frames += 1;
      if (frames < 45) {
        requestAnimationFrame(tick);
        return;
      }
      if (!deltas.length) {
        resolve(null);
        return;
      }
      deltas.sort((a, b) => a - b);
      const median = deltas[Math.floor(deltas.length / 2)];
      resolve(Math.round(1000 / median));
    };
    requestAnimationFrame(tick);
  });
}

function platformFacts(nav: NavigatorInfo, highEntropy: Record<string, any>): DeviceFact[] {
  const facts: DeviceFact[] = [];
  const uaData = nav.userAgentData;
  const platform = highEntropy.platform || uaData?.platform || '';
  facts.push({ label: 'Operating system', value: text(platform) });
  if (highEntropy.platformVersion) {
    facts.push({ label: 'OS version', value: String(highEntropy.platformVersion), note: 'Reported by the browser client hints.' });
  }
  if (highEntropy.architecture) {
    facts.push({
      label: 'Architecture',
      value: `${highEntropy.architecture}${highEntropy.bitness ? ` · ${highEntropy.bitness}-bit` : ''}`,
    });
  }
  if (highEntropy.model) facts.push({ label: 'Device model', value: String(highEntropy.model) });
  if (typeof uaData?.mobile === 'boolean') {
    facts.push({ label: 'Device type', value: uaData.mobile ? 'Mobile' : 'Desktop or laptop' });
  }
  const brands = (highEntropy.fullVersionList as { brand: string; version: string }[] | undefined) || uaData?.brands || [];
  const browser = brands.filter((b) => b.brand && !/Not.?A.?Brand/i.test(b.brand)).map((b) => `${b.brand} ${b.version}`).join(' · ');
  facts.push({ label: 'Browser', value: browser || nav.userAgent });
  facts.push({ label: 'Language', value: (nav.languages || [nav.language]).filter(Boolean).join(', ') || NOT_AVAILABLE });
  facts.push({ label: 'Time zone', value: Intl.DateTimeFormat().resolvedOptions().timeZone || NOT_AVAILABLE });
  facts.push({ label: 'Touch points', value: String(nav.maxTouchPoints ?? 0) });
  return facts;
}

function networkFacts(nav: NavigatorInfo): DeviceFact[] {
  const conn = nav.connection;
  if (!conn) {
    return [
      { label: 'Connection type', value: NOT_AVAILABLE, note: 'This browser does not show the network information API.' },
      { label: 'Browser state', value: nav.onLine ? 'Online' : 'Offline' },
    ];
  }
  return [
    { label: 'Connection type', value: text(conn.type || conn.effectiveType) },
    { label: 'Effective speed class', value: text(conn.effectiveType) },
    { label: 'Estimated downlink', value: conn.downlink != null ? `${conn.downlink} Mbit/s` : NOT_AVAILABLE, note: 'Browser estimate, not a speed test.' },
    { label: 'Estimated round trip', value: conn.rtt != null ? `${conn.rtt} ms` : NOT_AVAILABLE },
    { label: 'Data saver', value: typeof conn.saveData === 'boolean' ? (conn.saveData ? 'On' : 'Off') : NOT_AVAILABLE },
    { label: 'Browser state', value: nav.onLine ? 'Online' : 'Offline' },
  ];
}

function batteryFacts(battery: { level?: number; charging?: boolean } | null): DeviceFact[] {
  if (!battery) {
    return [
      { label: 'Battery level', value: NOT_AVAILABLE, note: 'This browser hides the battery status API.' },
      { label: 'Design capacity', value: NOT_AVAILABLE, note: 'Only a native tool can read the battery design capacity.' },
    ];
  }
  return [
    { label: 'Battery level', value: battery.level != null ? `${Math.round(battery.level * 100)}%` : NOT_AVAILABLE },
    { label: 'Power source', value: battery.charging ? 'Charging' : 'On battery' },
    { label: 'Design capacity', value: NOT_AVAILABLE, note: 'Only a native tool can read the battery design capacity.' },
  ];
}

function storageFacts(estimate: { quota?: number; usage?: number } | null): DeviceFact[] {
  if (!estimate || !estimate.quota) {
    return [{ label: 'Storage quota', value: NOT_AVAILABLE, note: 'This browser does not expose a storage estimate.' }];
  }
  const free = Math.max(0, (estimate.quota || 0) - (estimate.usage || 0));
  return [
    { label: 'Browser storage quota', value: formatBytes(estimate.quota), note: 'Space this browser may use. It is not the drive size.' },
    { label: 'Storage in use', value: formatBytes(estimate.usage || 0) },
    { label: 'Storage free', value: formatBytes(free) },
    { label: 'Drive model', value: NOT_AVAILABLE, note: 'Only a native tool can read the drive and its health.' },
  ];
}

async function safeCall<T>(run: () => Promise<T>): Promise<T | null> {
  try {
    return await run();
  } catch {
    return null;
  }
}

export async function scanDevice(): Promise<DeviceScan> {
  const nav = navigator as NavigatorInfo;
  const limitations: string[] = [];

  const highEntropy = await safeCall(async () => {
    const hints = ['platform', 'platformVersion', 'architecture', 'bitness', 'model', 'uaFullVersion', 'fullVersionList'];
    const data = nav.userAgentData?.getHighEntropyValues;
    if (!data) return null;
    return (await data.call(nav.userAgentData, hints)) || null;
  });

  const gpu = gpuInfo();
  const refreshRate = await measureRefreshRate();
  const battery = await safeCall(async () => (nav.getBattery ? await nav.getBattery() : null));
  const storageEstimate = await safeCall(async () => (navigator.storage?.estimate ? await navigator.storage.estimate() : null));

  const cores = nav.hardwareConcurrency;
  const memoryGb = nav.deviceMemory;

  if (!cores) limitations.push('This browser does not report the logical processor count.');
  if (!memoryGb) limitations.push('This browser does not report the memory size. Chrome and Edge report a rounded value with a cap of 8 GB.');
  if (gpu.masked) limitations.push('This browser hides the real GPU name and shows a generic string instead.');
  limitations.push('No browser can read the CPU model, the motherboard, the RAM speed, the drive model or hardware temperatures. The native NEXUS desktop agent reads those values on Windows.');

  const groups: DeviceGroup[] = [
    {
      key: 'cpu',
      title: 'Processor',
      tagline: 'Logical processors reported by the browser',
      color: '#65FFB5',
      facts: [
        { label: 'Logical processors', value: cores ? String(cores) : NOT_AVAILABLE },
        { label: 'Architecture', value: text(highEntropy?.architecture) },
        { label: 'CPU model', value: NOT_AVAILABLE, note: 'Browsers hide the CPU model name.' },
        { label: 'Current clock speed', value: NOT_AVAILABLE, note: 'Browsers do not report clock speed.' },
      ],
    },
    {
      key: 'ram',
      title: 'Memory',
      tagline: 'Rounded device memory',
      color: '#42D9FF',
      facts: [
        { label: 'Device memory', value: memoryGb ? formatGb(memoryGb) : NOT_AVAILABLE, note: memoryGb ? 'Browser value, rounded by the browser. It can be lower than the installed memory.' : undefined },
        { label: 'Free memory', value: NOT_AVAILABLE, note: 'Browsers do not report free memory.' },
        { label: 'Memory type and speed', value: NOT_AVAILABLE, note: 'Only a native tool can read this.' },
      ],
    },
    {
      key: 'gpu',
      title: 'Graphics',
      tagline: 'Adapter reported by WebGL',
      color: '#A78BFA',
      facts: [
        { label: 'Graphics adapter', value: gpu.renderer },
        { label: 'Vendor', value: gpu.vendor },
        { label: 'Graphics API', value: gpu.api },
        { label: 'Max texture size', value: gpu.maxTexture ? `${gpu.maxTexture} px` : NOT_AVAILABLE },
        { label: 'Video memory', value: NOT_AVAILABLE, note: 'Browsers do not report VRAM size.' },
      ],
    },
    {
      key: 'display',
      title: 'Display',
      tagline: 'Screen and frame timing',
      color: '#65FFB5',
      facts: [
        { label: 'Screen resolution', value: `${Math.round(window.screen.width * (window.devicePixelRatio || 1))} × ${Math.round(window.screen.height * (window.devicePixelRatio || 1))} px`, note: `${window.screen.width} × ${window.screen.height} CSS pixels.` },
        { label: 'Pixel ratio', value: `${Number(window.devicePixelRatio || 1).toFixed(2)}×` },
        { label: 'Color depth', value: `${window.screen.colorDepth}-bit` },
        { label: 'Measured refresh rate', value: refreshRate ? `${refreshRate} Hz` : NOT_AVAILABLE, note: 'Measured from 45 real animation frames on this device. Approximate.' },
        { label: 'Panel model', value: NOT_AVAILABLE, note: 'Browsers hide the panel model.' },
      ],
    },
    {
      key: 'storage',
      title: 'Storage',
      tagline: 'Browser storage estimate',
      color: '#65FFB5',
      facts: storageFacts(storageEstimate),
    },
    {
      key: 'battery',
      title: 'Battery',
      tagline: 'Battery status API',
      color: '#FFB547',
      facts: batteryFacts(battery),
    },
    {
      key: 'network',
      title: 'Network',
      tagline: 'Connection hints',
      color: '#42D9FF',
      facts: networkFacts(nav),
    },
    {
      key: 'system',
      title: 'System and browser',
      tagline: 'Client hints from this device',
      color: '#8B98A9',
      facts: platformFacts(nav, highEntropy || {}),
    },
  ];

  return { scannedAt: Date.now(), groups, limitations };
}

/** Small text report for download. Real values only. */
export function scanToJson(scan: DeviceScan): string {
  const facts: Record<string, Record<string, string>> = {};
  for (const group of scan.groups) {
    facts[group.title] = Object.fromEntries(group.facts.map((fact) => [fact.label, fact.value]));
  }
  return JSON.stringify(
    {
      generated_by: 'NEXUS visitor device scan',
      scanned_at: new Date(scan.scannedAt).toISOString(),
      note: 'Values were read from this browser on this device. Missing values stay unavailable.',
      facts,
      limitations: scan.limitations,
    },
    null,
    2,
  );
}
