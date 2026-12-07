export interface LabelSettings {
  _id: string;
  userId: string;

  templateId: string;
  labelSize: "4x6" | "4x4" | "A4";
  a4LabelsPerPage: 2 | 4;

  // Common
  showLogo: boolean;
  logoUrl?: string;
  hideCustomerMobile: boolean;
  hideCustomerOrderBarcode: boolean;

  // Warehouse
  hideGstNumber: boolean;
  hidePickupAddress: boolean;
  hideRtoAddress: boolean;
  hideRtoName: boolean;
  hidePickupMobile: boolean;
  hideRtoMobile: boolean;
  hidePickupName: boolean;

  // Product details
  hideHsn: boolean;
  hideSku: boolean;
  hideQty: boolean;
  hideTotalAmount: boolean;
  hideOrderAmount: boolean;
  hideProduct: boolean;

  createdAt: string;
  updatedAt: string;
}

export interface LabelSettingsResponse {
  settings: LabelSettings;
}
