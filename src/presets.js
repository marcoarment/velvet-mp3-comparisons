export const cbrRates = [32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
export const abrRates = [64, 80, 96, 112, 128, 160, 256];
export const presets = [
  ...cbrRates.map((kbps) => ({ id: String(kbps), label: kbps + " kbps", mode: "cbr", kbps })),
  ...abrRates.map((kbps) => ({ id: "abr-" + kbps, label: "ABR (" + kbps + "k)", mode: "abr", kbps })),
  { id: "v0", label: "VBR (V0)", mode: "vbr", quality: 0 },
];
export function preset(id) {
  const selected = presets.find((p) => p.id === String(id));
  if (!selected) throw Error("Choose a supported encoding preset.");
  return selected;
}
