import { describe, expect, it } from "vitest";
import { decodeMessage, decodePricing } from "./yahooStream";

// Hand-built protobuf: id="AAPL"(1), price=347.5f(2), time=zigzag(1792800000000)(3), marketHours=1(7),
// changePercent=-0.25f(8), dayVolume=zigzag(39000000)(9), unknown field 13 string, previousClose=348.25f(16).
function encode(): Uint8Array {
  const out: number[] = [];
  const varint = (v: bigint) => { do { let b = Number(v & 0x7fn); v >>= 7n; if (v) b |= 0x80; out.push(b); } while (v); };
  const key = (f: number, w: number) => varint(BigInt((f << 3) | w));
  const f32 = (v: number) => { const b = new DataView(new ArrayBuffer(4)); b.setFloat32(0, v, true); out.push(...new Uint8Array(b.buffer)); };
  const zz = (v: bigint) => (v << 1n) ^ (v >> 63n);
  key(1, 2); varint(4n); out.push(..."AAPL".split("").map((c) => c.charCodeAt(0)));
  key(2, 5); f32(347.5);
  key(3, 0); varint(zz(1792800000000n));
  key(7, 0); varint(1n);
  key(8, 5); f32(-0.25);
  key(9, 0); varint(zz(39000000n));
  key(13, 2); varint(3n); out.push(65, 66, 67);
  key(16, 5); f32(348.25);
  return new Uint8Array(out);
}

describe("Yahoo stream decoder", () => {
  it("decodes the pricing fields we use and skips unknown ones", () => {
    const t = decodePricing(encode())!;
    expect(t).toMatchObject({ id: "AAPL", price: 347.5, time: 1792800000000, marketHours: 1, changePercent: -0.25, dayVolume: 39000000, previousClose: 348.25 });
  });
  it("handles both raw base64 and the version=2 JSON envelope", () => {
    const b64 = btoa(String.fromCharCode(...encode()));
    expect(decodeMessage(b64)?.id).toBe("AAPL");
    expect(decodeMessage(JSON.stringify({ type: "pricing", message: b64 }))?.price).toBe(347.5);
  });
  it("rejects garbage without throwing", () => {
    expect(decodeMessage("not base64!!")).toBeNull();
    expect(decodePricing(new Uint8Array([0xff, 0xff]))).toBeNull();
    expect(decodeMessage("{}")).toBeNull();
  });
});
