import { validateSpecialOrderInput } from "../validation";

describe("validateSpecialOrderInput (UJ-11 mobile parity)", () => {
  it("accepts a valid medication availability request", () => {
    const res = validateSpecialOrderInput({
      customerName: "أحمد محمد",
      customerPhone: "01012345678",
      medicationName: "Augmentin 1g",
      strength: "1000mg",
      quantity: 2,
    });
    expect(res.valid).toBe(true);
  });

  it("rejects missing customer name", () => {
    const res = validateSpecialOrderInput({
      customerName: " ",
      customerPhone: "01012345678",
      medicationName: "Panadol",
    });
    expect(res.valid).toBe(false);
    expect(res.errorEn).toContain("requester name");
  });

  it("rejects invalid phone number", () => {
    const res = validateSpecialOrderInput({
      customerName: "Sara Ali",
      customerPhone: "123",
      medicationName: "Lantus Solostar",
    });
    expect(res.valid).toBe(false);
    expect(res.errorEn).toContain("phone");
  });

  it("rejects out-of-range quantity", () => {
    const res = validateSpecialOrderInput({
      customerName: "Sara Ali",
      customerPhone: "01012345678",
      medicationName: "Lantus Solostar",
      quantity: 99,
    });
    expect(res.valid).toBe(false);
    expect(res.errorEn).toContain("Quantity");
  });
});
