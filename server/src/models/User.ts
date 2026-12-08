import mongoose, { Schema, type Document } from "mongoose";

export enum UserRole {
  USER = "user",
  ADMIN = "admin",
  SUPERADMIN = "superadmin",
}

export const USER_ROLES = Object.values(UserRole);
export const ADMIN_ROLES: UserRole[] = [UserRole.ADMIN, UserRole.SUPERADMIN];

export enum TeamRole {
  OWNER = "owner",
  MEMBER = "member",
}

export const TEAM_ROLES = Object.values(TeamRole);

export interface IUser extends Document {
  _id: mongoose.Types.ObjectId;
  email?: string;
  phone?: string;
  merchantId?: string;
  name?: string;
  firstName?: string;
  lastName?: string;
  role: UserRole;
  isDemoData?: boolean;
  /**
   * Team membership: when set, this user is a sub-account of `parentUserId`
   * (the seller) and operates within that seller's data scope. Owners have
   * `parentUserId = null` and `teamRole = "owner"`.
   */
  parentUserId?: mongoose.Types.ObjectId | null;
  teamRole: TeamRole;
  // Admin scoping (only meaningful when role === "admin"; ignored for "superadmin" and "user")
  assignedSellerIds: mongoose.Types.ObjectId[];
  canAccessAllSellers?: boolean;
  permissions: string[];
  designation?: string;
  roleLabel?: string;
  passwordHash?: string; // bcrypt hash — excluded from queries by default (select: false)
  pincode?: string;
  city?: string;
  state?: string;
  businessName?: string;
  brandName?: string;
  website?: string;
  supportEmail?: string;
  contactNumber?: string;
  address?: string;
  sellsOn?: string[];
  monthlyShipmentVolume?: string;
  integrationsOfInterest?: string[];
  lastLogin?: Date;
  isActive: boolean;
  onboardingComplete: boolean;
  isVerified: boolean;
  plan: string;
  isReferralPartner?: boolean;
  isReferralOnly?: boolean;
  referredBy?: string;
  affiliateLoginToken?: string;
  affiliateLoginTokenExpiry?: Date;
  sellerReferralCode?: string;
  affiliateCodeVerified?: boolean;
  isDeleted?: boolean;
  deletedAt?: Date;
  codPayoutCycleId?: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<IUser>(
  {
    email: {
      type: String,
      unique: true,
      sparse: true, // allows multiple null values
      lowercase: true,
      trim: true,
    },
    phone: {
      type: String,
      unique: true,
      sparse: true,
      trim: true,
    },
    merchantId: {
      type: String,
      unique: true,
      sparse: true,
      trim: true,
    },
    name: { type: String, trim: true },
    firstName: { type: String, trim: true },
    lastName: { type: String, trim: true },
    role: { type: String, enum: USER_ROLES, default: UserRole.USER },
    isDemoData: { type: Boolean, default: false },
    parentUserId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
      index: true,
    },
    teamRole: { type: String, enum: TEAM_ROLES, default: TeamRole.OWNER },
    assignedSellerIds: [{ type: Schema.Types.ObjectId, ref: "User", index: true }],
    canAccessAllSellers: { type: Boolean, default: false },
    permissions: { type: [String], default: [] },
    designation: { type: String, trim: true },
    roleLabel: { type: String, trim: true },
    passwordHash: { type: String, select: false }, // never returned unless explicitly requested
    pincode: { type: String, trim: true },
    city: { type: String, trim: true },
    state: { type: String, trim: true },
    businessName: { type: String, trim: true },
    brandName: { type: String, trim: true },
    website: { type: String, trim: true },
    supportEmail: { type: String, trim: true, lowercase: true },
    contactNumber: { type: String, trim: true },
    address: { type: String, trim: true },
    sellsOn: [{ type: String }],
    monthlyShipmentVolume: { type: String },
    integrationsOfInterest: [{ type: String }],
    lastLogin: { type: Date },
    isActive: { type: Boolean, default: true },
    onboardingComplete: { type: Boolean, default: false },
    isVerified: { type: Boolean, default: false },
    plan: { type: String, default: "basic", trim: true, lowercase: true },
    isReferralPartner: { type: Boolean, default: false },
    isReferralOnly: { type: Boolean, default: false },
    referredBy: { type: String, trim: true },
    affiliateLoginToken: { type: String, select: false },
    affiliateLoginTokenExpiry: { type: Date, select: false },
    sellerReferralCode: { type: String, unique: true, sparse: true, trim: true, uppercase: true },
    affiliateCodeVerified: { type: Boolean, default: false },
    isDeleted: { type: Boolean, default: false, index: true },
    deletedAt: { type: Date },
    codPayoutCycleId: {
      type: Schema.Types.ObjectId,
      ref: "CodPayoutCycle",
      default: null,
      index: true,
    },
  },
  { timestamps: true },
);

export const User = mongoose.model<IUser>("User", userSchema, "demo_panel_users");
