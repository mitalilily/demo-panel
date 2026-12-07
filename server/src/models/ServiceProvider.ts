import mongoose, { Schema, type Document } from "mongoose";

export interface ICredentialFieldDef {
  key: string;
  label: string;
  type: "text" | "password";
  required: boolean;
}

export interface ICredentialBlock {
  fields: ICredentialFieldDef[];
  description: string;
  values: Record<string, string>;
}

export interface IB2bCredentialBlock extends ICredentialBlock {
  sameAsB2c: boolean;
}

export interface IServiceProvider extends Document {
  _id: mongoose.Types.ObjectId;
  serviceProvider: string;
  displayName: string;
  description: string;
  isEnabled: boolean;
  status: "active" | "inactive";
  logoUrl: string;
  credentials: {
    b2c: ICredentialBlock;
    b2b: IB2bCredentialBlock;
  };
  createdAt: Date;
  updatedAt: Date;
}

const credentialFieldDefSchema = new Schema(
  {
    key: { type: String, required: true },
    label: { type: String, required: true },
    type: { type: String, enum: ["text", "password"], required: true },
    required: { type: Boolean, required: true },
  },
  { _id: false },
);

const serviceProviderSchema = new Schema<IServiceProvider>(
  {
    serviceProvider: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    displayName: { type: String, required: true },
    description: { type: String, default: "" },
    logoUrl: { type: String, default: "" },
    isEnabled: { type: Boolean, default: true },
    status: {
      type: String,
      enum: ["active", "inactive"],
      default: "inactive",
    },
    credentials: {
      b2c: {
        fields: { type: [credentialFieldDefSchema], default: [] },
        description: { type: String, default: "" },
        values: { type: Schema.Types.Mixed, default: {} },
      },
      b2b: {
        fields: { type: [credentialFieldDefSchema], default: [] },
        description: { type: String, default: "" },
        values: { type: Schema.Types.Mixed, default: {} },
        sameAsB2c: { type: Boolean, default: false },
      },
    },
  },
  { timestamps: true },
);

export const ServiceProvider = mongoose.model<IServiceProvider>(
  "ServiceProvider",
  serviceProviderSchema, "demo_panel_service_providers",
);
