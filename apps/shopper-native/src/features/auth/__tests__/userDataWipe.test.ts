import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCartStore } from "@/stores/cart";
import { wipeUserData } from "../userDataWipe";

let mockCartUserId: string | null = null;
const mockClearCart = jest.fn();
const mockReset = jest.fn();

jest.mock("@react-native-async-storage/async-storage", () => ({
  multiRemove: jest.fn(async () => {}),
}));
jest.mock("@/stores/cart", () => ({
  useCartStore: { getState: () => ({ userId: mockCartUserId, clearCart: mockClearCart }) },
}));
jest.mock("@/stores/wishlist", () => ({ useWishlistStore: { getState: () => ({ clear: mockReset }) } }));
jest.mock("@/stores/orders", () => ({ useOrderStore: { getState: () => ({ clearOrders: mockReset }) } }));
jest.mock("@/stores/prescriptionsStore", () => ({
  usePrescriptionsStore: { getState: () => ({ reset: mockReset }) },
}));
jest.mock("@/stores/healthProfileStore", () => ({
  useHealthProfileStore: { getState: () => ({ reset: mockReset }) },
}));
jest.mock("@/features/addresses/store", () => ({ useAddressStore: { getState: () => ({ reset: mockReset }) } }));
jest.mock("@/features/payment/store", () => ({ usePaymentStore: { getState: () => ({ reset: mockReset }) } }));

describe("account data scrub", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCartUserId = null;
  });

  it("keeps a verified guest cart while removing account-scoped data", async () => {
    await wipeUserData({ preserveGuestCart: true });

    expect(useCartStore.getState().clearCart).not.toHaveBeenCalled();
    expect(mockReset).toHaveBeenCalledTimes(6);
    expect(AsyncStorage.multiRemove).toHaveBeenCalledWith(
      expect.not.arrayContaining(["curemarket-cart-v1"]),
    );
    const removed = jest.mocked(AsyncStorage.multiRemove).mock.calls[0][0];
    expect(removed).toEqual(expect.arrayContaining(["um_orders_v1", "up.prescriptions", "curemarket-addresses-v1"]));
  });

  it("never preserves an account-owned cart, even when requested", async () => {
    mockCartUserId = "other-account";
    await wipeUserData({ preserveGuestCart: true });

    expect(mockClearCart).toHaveBeenCalledTimes(1);
    expect(AsyncStorage.multiRemove).toHaveBeenCalledWith(
      expect.arrayContaining(["curemarket-cart-v1"]),
    );
  });

  it("removes the cart on ordinary sign-out", async () => {
    await wipeUserData();

    expect(mockClearCart).toHaveBeenCalledTimes(1);
    expect(AsyncStorage.multiRemove).toHaveBeenCalledWith(
      expect.arrayContaining(["curemarket-cart-v1"]),
    );
  });
});
