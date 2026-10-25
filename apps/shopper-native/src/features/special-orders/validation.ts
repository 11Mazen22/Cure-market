export interface SpecialOrderRequestInput {
  customerName: string;
  customerPhone: string;
  medicationName: string;
  strength?: string;
  quantity?: number;
  notes?: string;
  prescriptionRef?: string;
}

export function validateSpecialOrderInput(input: SpecialOrderRequestInput): {
  valid: boolean;
  errorAr?: string;
  errorEn?: string;
} {
  if (!input.customerName || input.customerName.trim().length < 2) {
    return {
      valid: false,
      errorAr: "يرجى إدخال اسم المريض أو مقدم الطلب",
      errorEn: "Please enter the requester name",
    };
  }
  const cleanPhone = (input.customerPhone ?? "").replace(/[^\d+]/g, "");
  if (cleanPhone.length < 8) {
    return {
      valid: false,
      errorAr: "يرجى إدخال رقم هاتف صحيح للتواصل",
      errorEn: "Please enter a valid contact phone number",
    };
  }
  if (!input.medicationName || input.medicationName.trim().length < 2) {
    return {
      valid: false,
      errorAr: "يرجى إدخال اسم الدواء المطلوب",
      errorEn: "Please enter the requested medication name",
    };
  }
  const qty = input.quantity ?? 1;
  if (!Number.isInteger(qty) || qty < 1 || qty > 50) {
    return {
      valid: false,
      errorAr: "يجب أن تكون الكمية بين 1 و 50",
      errorEn: "Quantity must be an integer between 1 and 50",
    };
  }
  return { valid: true };
}
