/** The scans of a parcel, in the order they are made. */
export const Kind = {
  Ordered: 1,
  PickedUp: 2,
  AtHub: 3,
  LeftHub: 4,
  OutForDelivery: 5,
  Delivered: 6,
} as const;
export type Kind = (typeof Kind)[keyof typeof Kind];
