const sent: any[] = [];
const orig = (window as any).chrome ?? {};
(window as any).chrome = Object.assign(Object.create(orig), {
  runtime: { id: 'probe-extension-id', sendMessage: async (m: any) => { sent.push(m); }, onMessage: { addListener: (fn: any) => { (window as any).__la.listener = fn; } } },
});
(window as any).__la = { listener: null, sent };
(globalThis as any).defineContentScript = (cfg: any) => cfg;
export {};
