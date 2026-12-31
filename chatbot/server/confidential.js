// Defence in depth for confidential employer work. The source documents no longer
// contain these details; this list also drops any chunk that would mention them
// (for example after a careless data refresh), and flags answers that repeat them.
// Add a term here whenever something new becomes off limits.
const TERMS = [
  /braco/i,
  /museum of solutions/i,
  /inquiry[- ]to[- ]quotation/i,
  /quotation engine/i,
  /live image generation/i,
  /transcription[- ]gpt/i,
  /speech-to-visuals?/i,
];

export const isConfidential = (text) => TERMS.some((re) => re.test(text));
