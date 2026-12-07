import { useState, useMemo, useEffect } from "react";
import {
  Select,
  Input,
  InputNumber,
  Button,
  message,
  Segmented,
  DatePicker,
  Tooltip,
} from "antd";
import { useForm, Controller, useFieldArray } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  ShoppingCart,
  Plus,
  Trash2,
  Package,
  User,
  MapPin,
  CreditCard,
  FileText,
  Box,
  Building2,
  Info,
  Truck,
} from "lucide-react";
import PageHeader from "@/components/common/PageHeader";
import AsyncSelect from "@/components/common/AsyncSelect";
import { useUsers } from "@/features/users/queries";
import {
  useCreateManualOrder,
  useUserPickupAddresses,
} from "../queries";
import { usePincodeLookup } from "@/features/serviceability/queries";
import { regex } from "@/lib/constants";
import { formatCurrency } from "@/lib/utils";
import { orderFormSchema, ORDER_DEFAULTS, type OrderFormValues } from "../schemas";
import dayjs from "dayjs";

interface Props {
  courierId: string;
}

export default function CreateOrderTab({ courierId }: Props) {
  const [userSearch, setUserSearch] = useState("");
  const [pincodeAutoFilled, setPincodeAutoFilled] = useState(false);

  const {
    control,
    handleSubmit,
    watch,
    reset,
    setValue,
    formState: { errors },
  } = useForm<OrderFormValues>({
    resolver: zodResolver(orderFormSchema),
    defaultValues: ORDER_DEFAULTS,
  });

  const {
    fields: productFields,
    append: appendProduct,
    remove: removeProduct,
  } = useFieldArray({ control, name: "products" });

  const {
    fields: invoiceFields,
    append: appendInvoice,
    remove: removeInvoice,
  } = useFieldArray({ control, name: "invoices" });

  const orderType = watch("orderType");
  const paymentType = watch("paymentType");
  const userId = watch("userId");
  const pickupAddressId = watch("pickupAddressId");
  const weight = watch("weight");
  const length = watch("length");
  const breadth = watch("breadth");
  const height = watch("height");
  const orderAmount = watch("orderAmount");
  const discount = watch("discount");
  const transactionFee = watch("transactionFee");
  const products = watch("products");
  const invoices = watch("invoices");

  const { data: usersData, isLoading: usersLoading } = useUsers({
    search: userSearch || undefined,
    limit: 50,
  });
  const { data: pickupData } = useUserPickupAddresses(userId || undefined);
  const createOrder = useCreateManualOrder();
  const pincodeLookup = usePincodeLookup();

  const users = usersData?.users ?? [];
  const pickupAddresses = pickupData?.addresses ?? [];

  function handlePincodeBlur() {
    const pincode = watch("pincode");
    if (!regex.pincode.test(pincode)) return;
    pincodeLookup.mutate(pincode, {
      onSuccess: (result) => {
        setValue("city", result.city);
        setValue("state", result.state);
        setPincodeAutoFilled(true);
      },
    });
  }

  function handlePincodeChange(val: string, fieldOnChange: (v: string) => void) {
    fieldOnChange(val);
    if (pincodeAutoFilled) {
      setPincodeAutoFilled(false);
      setValue("city", "");
      setValue("state", "");
    }
  }

  // Computed values
  const actualWeightKg = weight / 1000;
  const volumetricWeight = (length * breadth * height) / 5000;
  const chargeableWeight = Math.max(actualWeightKg, volumetricWeight, 0.5);

  const productTotal = useMemo(
    () => products.reduce((sum, p) => sum + (p.unitPrice || 0) * (p.quantity || 0), 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [JSON.stringify(products.map((p) => [p.unitPrice, p.quantity]))],
  );

  // Auto-calculate order amount from products + transaction fee - discount
  useEffect(() => {
    const total = productTotal + (transactionFee || 0) - (discount || 0);
    setValue("orderAmount", Math.max(total, 0));
  }, [productTotal, transactionFee, discount, setValue]);

  function onSubmit(values: OrderFormValues) {
    createOrder.mutate(
      {
        userId: values.userId,
        courierId,
        orderType: values.orderType,
        paymentType: values.paymentType,
        orderAmount: values.orderAmount,
        codAmount: values.paymentType === "cod" ? values.codAmount : undefined,
        weight: values.weight,
        length: values.length,
        breadth: values.breadth,
        height: values.height,
        products: values.products.map((p) => ({
          name: p.name,
          unitPrice: p.unitPrice,
          quantity: p.quantity,
          ...(p.description ? { description: p.description } : {}),
          ...(p.taxRate ? { taxRate: p.taxRate } : {}),
          ...(p.hsn ? { hsn: p.hsn } : {}),
        })),
        deliveryAddress: {
          contactName: values.contactName,
          phone: values.phone,
          email: values.email || undefined,
          addressLine1: values.addressLine1,
          addressLine2: values.addressLine2 || undefined,
          city: values.city,
          state: values.state,
          pincode: values.pincode,
        },
        pickupAddressId: values.pickupAddressId,
        preferredPickupDate: values.preferredPickupDate,
        preferredPickupTime: values.preferredPickupTime,
        manualRateOverride: values.manualRateOverride,
        ...(values.orderType === "B2B"
          ? {
              companyName: values.companyName,
              gstin: values.gstin || undefined,
              invoices: values.invoices.filter((inv) => inv.invoiceNumber),
            }
          : {}),
        ...(values.transactionFee ? { transactionFee: values.transactionFee } : {}),
        ...(values.discount ? { discount: values.discount } : {}),
        ...(values.paymentType === "cod" && values.prepaidAmount
          ? { prepaidAmount: values.prepaidAmount }
          : {}),
      },
      {
        onSuccess: (result) => {
          message.success(
            `Order created! AWB: ${result.order.awb} | Total: ${formatCurrency(result.order.totalCharge)}`,
          );
          reset({
            ...ORDER_DEFAULTS,
            userId: values.userId,
            pickupAddressId: values.pickupAddressId,
          });
          setPincodeAutoFilled(false);
        },
      },
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        icon={ShoppingCart}
        title="Create Manual Order"
        subtitle="Create an order for a user using this manual courier"
        card={false}
      />

      <div className="flex flex-col lg:flex-row gap-6">
        {/* Left — Form */}
        <div className="flex-1 space-y-5 min-w-0">
          {/* Order Type & User Selection */}
          <Section icon={User} title="Order Setup">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Label>Order Type</Label>
                <Controller
                  control={control}
                  name="orderType"
                  render={({ field }) => (
                    <Segmented
                      {...field}
                      options={[
                        { label: "B2C", value: "B2C" },
                        { label: "B2B", value: "B2B" },
                      ]}
                      block
                    />
                  )}
                />
              </div>
              <div>
                <Label>Payment Type</Label>
                <Controller
                  control={control}
                  name="paymentType"
                  render={({ field }) => (
                    <Segmented
                      {...field}
                      options={[
                        { label: "Prepaid", value: "prepaid" },
                        { label: "COD", value: "cod" },
                      ]}
                      block
                    />
                  )}
                />
              </div>
            </div>
            <div>
              <Label required>Select User</Label>
              <Controller
                control={control}
                name="userId"
                render={({ field }) => (
                  <AsyncSelect
                    {...field}
                    placeholder="Search by name, email, or phone..."
                    className="w-full"
                    allowClear
                    loading={usersLoading}
                    onAsyncSearch={setUserSearch}
                    emptyPrompt="Type to search users..."
                    noResultsText="No users found"
                    onChange={(val) => {
                      field.onChange(val ?? "");
                      setValue("pickupAddressId", "");
                    }}
                    status={errors.userId ? "error" : undefined}
                    optionLabelProp="label"
                    options={users.map((u) => ({
                      label: u.name || u.firstName || u.email || u.phone || "—",
                      value: u.id,
                    }))}
                    optionRender={(option) => {
                      const u = users.find((usr) => usr.id === option.value);
                      if (!u) return option.label;
                      return (
                        <div className="py-1">
                          <div className="font-medium text-foreground">
                            {u.name || [u.firstName, u.lastName].filter(Boolean).join(" ") || "—"}
                            {u.businessName && (
                              <span className="ml-1.5 text-xs font-normal text-muted">
                                ({u.businessName})
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-muted flex gap-3 mt-0.5">
                            {u.email && <span>{u.email}</span>}
                            {u.phone && <span>{u.phone}</span>}
                          </div>
                        </div>
                      );
                    }}
                  />
                )}
              />
              {errors.userId && (
                <p className="text-xs text-red-500 mt-1">{errors.userId.message}</p>
              )}
            </div>

          </Section>

          {/* Pickup Details */}
          <Section icon={Truck} title="Pickup Details">
            {!userId ? (
              <div className="flex flex-col items-center justify-center py-8 text-center">
                <div className="w-10 h-10 rounded-xl bg-muted/10 flex items-center justify-center mb-3">
                  <User className="w-5 h-5 text-muted" />
                </div>
                <p className="text-sm font-medium text-muted">Select a user first</p>
                <p className="text-xs text-muted/70 mt-1">
                  Choose a user above to load their pickup addresses
                </p>
              </div>
            ) : (
              <>
              <div>
                <Label required>Pickup Address</Label>
                {pickupAddresses.length > 0 ? (
                  <>
                    <Controller
                      control={control}
                      name="pickupAddressId"
                      render={({ field }) => (
                        <Select
                          {...field}
                          showSearch
                          placeholder="Search by nickname, city, or pincode..."
                          className="w-full"
                          status={errors.pickupAddressId ? "error" : undefined}
                          filterOption={(input, option) => {
                            const a = pickupAddresses.find((addr) => addr._id === option?.value);
                            if (!a) return false;
                            const term = input.toLowerCase();
                            return (
                              a.nickname.toLowerCase().includes(term) ||
                              a.contactName.toLowerCase().includes(term) ||
                              a.city.toLowerCase().includes(term) ||
                              a.pincode.includes(term)
                            );
                          }}
                          optionLabelProp="label"
                          options={pickupAddresses.map((a) => ({
                            label: `${a.nickname}${a.isPrimary ? " (Primary)" : ""} — ${a.city}, ${a.pincode}`,
                            value: a._id,
                          }))}
                          optionRender={(option) => {
                            const a = pickupAddresses.find((addr) => addr._id === option.value);
                            if (!a) return option.label;
                            return (
                              <div className="py-1">
                                <div className="font-medium text-foreground flex items-center gap-1.5">
                                  {a.nickname}
                                  {a.isPrimary && (
                                    <span className="text-xs px-1.5 py-0.5 rounded bg-primary/10 text-primary font-medium">
                                      Primary
                                    </span>
                                  )}
                                </div>
                                <div className="text-xs text-muted mt-0.5">
                                  {a.contactName} &middot; {a.phone}
                                </div>
                                <div className="text-xs text-muted">
                                  {a.addressLine1}, {a.city}, {a.state} — {a.pincode}
                                </div>
                              </div>
                            );
                          }}
                        />
                      )}
                    />
                    {errors.pickupAddressId && (
                      <p className="text-xs text-red-500 mt-1">{errors.pickupAddressId.message}</p>
                    )}
                  </>
                ) : (
                  <p className="text-sm text-muted">
                    No pickup addresses found for this user.
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <Label required>Preferred Pickup Date</Label>
                  <Controller
                    control={control}
                    name="preferredPickupDate"
                    render={({ field }) => (
                      <DatePicker
                        value={field.value ? dayjs(field.value) : null}
                        onChange={(date) => field.onChange(date ? date.format("YYYY-MM-DD") : "")}
                        className="w-full"
                        placeholder="Select pickup date"
                        disabledDate={(current) => current && current < dayjs().startOf("day")}
                        status={errors.preferredPickupDate ? "error" : undefined}
                      />
                    )}
                  />
                  {errors.preferredPickupDate && (
                    <p className="text-xs text-red-500 mt-1">{errors.preferredPickupDate.message}</p>
                  )}
                </div>
                <div>
                  <Label required>Preferred Pickup Time</Label>
                  <Controller
                    control={control}
                    name="preferredPickupTime"
                    render={({ field }) => (
                      <Select
                        {...field}
                        placeholder="Select pickup time"
                        className="w-full"
                        status={errors.preferredPickupTime ? "error" : undefined}
                        options={[
                          { label: "9:00 AM", value: "9:00 AM" },
                          { label: "10:00 AM", value: "10:00 AM" },
                          { label: "11:00 AM", value: "11:00 AM" },
                          { label: "12:00 PM", value: "12:00 PM" },
                          { label: "1:00 PM", value: "1:00 PM" },
                          { label: "2:00 PM", value: "2:00 PM" },
                          { label: "3:00 PM", value: "3:00 PM" },
                          { label: "4:00 PM", value: "4:00 PM" },
                          { label: "5:00 PM", value: "5:00 PM" },
                          { label: "6:00 PM", value: "6:00 PM" },
                        ]}
                      />
                    )}
                  />
                  {errors.preferredPickupTime && (
                    <p className="text-xs text-red-500 mt-1">{errors.preferredPickupTime.message}</p>
                  )}
                </div>
              </div>
              </>
            )}
          </Section>

          {/* B2B Company Details */}
          {orderType === "B2B" && (
            <Section icon={Building2} title="Business Details">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <Label required>Company Name</Label>
                  <Controller
                    control={control}
                    name="companyName"
                    render={({ field }) => (
                      <Input {...field} placeholder="e.g. Acme Pvt Ltd" />
                    )}
                  />
                </div>
                <div>
                  <Label>GSTIN</Label>
                  <Controller
                    control={control}
                    name="gstin"
                    render={({ field }) => (
                      <Input
                        {...field}
                        onChange={(e) => field.onChange(e.target.value.toUpperCase())}
                        placeholder="e.g. 22AAAAA0000A1Z5"
                        maxLength={15}
                      />
                    )}
                  />
                </div>
              </div>
            </Section>
          )}

          {/* Delivery Address */}
          <Section icon={MapPin} title="Delivery Address">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Label required>
                  {orderType === "B2B" ? "Contact Person" : "Buyer Name"}
                </Label>
                <Controller
                  control={control}
                  name="contactName"
                  render={({ field }) => (
                    <Input
                      {...field}
                      placeholder="e.g. Rahul Sharma"
                      status={errors.contactName ? "error" : undefined}
                    />
                  )}
                />
                {errors.contactName && (
                  <p className="text-xs text-red-500 mt-0.5">{errors.contactName.message}</p>
                )}
              </div>
              <div>
                <Label required>Phone</Label>
                <Controller
                  control={control}
                  name="phone"
                  render={({ field }) => (
                    <Input
                      {...field}
                      placeholder="e.g. 9876543210"
                      maxLength={10}
                      status={errors.phone ? "error" : undefined}
                    />
                  )}
                />
                {errors.phone && (
                  <p className="text-xs text-red-500 mt-0.5">{errors.phone.message}</p>
                )}
              </div>
              <div>
                <Label>Email</Label>
                <Controller
                  control={control}
                  name="email"
                  render={({ field }) => (
                    <Input {...field} placeholder="e.g. rahul@example.com" />
                  )}
                />
              </div>
              <div>
                <Label required>Pincode</Label>
                <Controller
                  control={control}
                  name="pincode"
                  render={({ field }) => (
                    <Input
                      {...field}
                      placeholder="e.g. 560001"
                      maxLength={6}
                      status={errors.pincode ? "error" : undefined}
                      onChange={(e) => handlePincodeChange(e.target.value, field.onChange)}
                      onBlur={() => { field.onBlur(); handlePincodeBlur(); }}
                    />
                  )}
                />
                {errors.pincode && (
                  <p className="text-xs text-red-500 mt-0.5">{errors.pincode.message}</p>
                )}
              </div>
              <div className="sm:col-span-2">
                <Label required>Address Line 1</Label>
                <Controller
                  control={control}
                  name="addressLine1"
                  render={({ field }) => (
                    <Input
                      {...field}
                      placeholder="e.g. 42, MG Road, Near City Mall"
                      status={errors.addressLine1 ? "error" : undefined}
                    />
                  )}
                />
              </div>
              <div className="sm:col-span-2">
                <Label>Address Line 2</Label>
                <Controller
                  control={control}
                  name="addressLine2"
                  render={({ field }) => (
                    <Input {...field} placeholder="e.g. Landmark, Floor, Building name" />
                  )}
                />
              </div>
              <div>
                <Label required>City</Label>
                <Controller
                  control={control}
                  name="city"
                  render={({ field }) => (
                    <Input
                      {...field}
                      placeholder="e.g. Bengaluru"
                      disabled={pincodeAutoFilled}
                      status={errors.city ? "error" : undefined}
                    />
                  )}
                />
              </div>
              <div>
                <Label required>State</Label>
                <Controller
                  control={control}
                  name="state"
                  render={({ field }) => (
                    <Input
                      {...field}
                      placeholder="e.g. Karnataka"
                      disabled={pincodeAutoFilled}
                      status={errors.state ? "error" : undefined}
                    />
                  )}
                />
              </div>
            </div>
          </Section>

          {/* Products */}
          <Section
            icon={Package}
            title="Products"
            action={
              <Button
                size="small"
                icon={<Plus size={14} />}
                onClick={() =>
                  appendProduct({ name: "", unitPrice: 0, quantity: 1, description: "", taxRate: 0, hsn: "" })
                }
              >
                Add Product
              </Button>
            }
          >
            <div className="space-y-3">
              {productFields.map((field, idx) => (
                <div
                  key={field.id}
                  className="border border-border-light rounded-lg p-3 bg-background-elevated space-y-3"
                >
                  <div className="grid grid-cols-2 sm:grid-cols-[1fr_7rem_5rem_auto] gap-3 items-start">
                    <div className="col-span-2 sm:col-span-1">
                      <Label required>Product Name</Label>
                      <Controller
                        control={control}
                        name={`products.${idx}.name`}
                        render={({ field: f }) => (
                          <Input
                            {...f}
                            placeholder="e.g. Cotton T-Shirt (Black, L)"
                            status={errors.products?.[idx]?.name ? "error" : undefined}
                          />
                        )}
                      />
                    </div>
                    <div>
                      <Label required>Unit Price</Label>
                      <Controller
                        control={control}
                        name={`products.${idx}.unitPrice`}
                        render={({ field: f }) => (
                          <InputNumber
                            {...f}
                            min={0}
                            prefix="₹"
                            className="w-full"
                            placeholder="0.00"
                          />
                        )}
                      />
                    </div>
                    <div>
                      <Label required>Qty</Label>
                      <Controller
                        control={control}
                        name={`products.${idx}.quantity`}
                        render={({ field: f }) => (
                          <InputNumber {...f} min={1} className="w-full" />
                        )}
                      />
                    </div>
                    {productFields.length > 1 && (
                      <button
                        className="p-1 mt-5 rounded hover:bg-background text-muted hover:text-red-500 transition-colors self-start"
                        onClick={() => removeProduct(idx)}
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>
                  {/* Optional fields row */}
                  <div className="grid grid-cols-2 sm:grid-cols-[1fr_6rem_7rem] gap-3 items-end">
                    <div className="col-span-2 sm:col-span-1">
                      <Label>Description</Label>
                      <Controller
                        control={control}
                        name={`products.${idx}.description`}
                        render={({ field: f }) => (
                          <Input
                            {...f}
                            placeholder="Optional product description"
                            size="small"
                          />
                        )}
                      />
                    </div>
                    <div>
                      <Label>Tax Rate %</Label>
                      <Controller
                        control={control}
                        name={`products.${idx}.taxRate`}
                        render={({ field: f }) => (
                          <InputNumber
                            {...f}
                            min={0}
                            max={100}
                            className="w-full"
                            size="small"
                            placeholder="0"
                          />
                        )}
                      />
                    </div>
                    <div>
                      <Label>HSN Code</Label>
                      <Controller
                        control={control}
                        name={`products.${idx}.hsn`}
                        render={({ field: f }) => (
                          <Input
                            {...f}
                            placeholder="e.g. 6109"
                            size="small"
                          />
                        )}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </Section>

          {/* B2B Invoices */}
          {orderType === "B2B" && (
            <Section
              icon={FileText}
              title="Invoice Details"
              action={
                <Button
                  size="small"
                  icon={<Plus size={14} />}
                  onClick={() =>
                    appendInvoice({
                      invoiceNumber: "",
                      invoiceDate: dayjs().format("YYYY-MM-DD"),
                      invoiceValue: 0,
                      ebnNumber: "",
                    })
                  }
                >
                  Add Invoice
                </Button>
              }
            >
              <div className="space-y-3">
                {invoiceFields.map((field, idx) => (
                  <div
                    key={field.id}
                    className="border border-border-light rounded-lg p-3 bg-background-elevated"
                  >
                    <div className="grid grid-cols-2 sm:grid-cols-[1fr_10rem_8rem_9rem_auto] gap-3 items-start">
                      <div className="col-span-2 sm:col-span-1">
                        <Label required>Invoice Number</Label>
                        <Controller
                          control={control}
                          name={`invoices.${idx}.invoiceNumber`}
                          render={({ field: f }) => (
                            <Input {...f} placeholder="e.g. INV-2026-001" />
                          )}
                        />
                      </div>
                      <div>
                        <Label required>Invoice Date</Label>
                        <Controller
                          control={control}
                          name={`invoices.${idx}.invoiceDate`}
                          render={({ field: f }) => (
                            <DatePicker
                              value={f.value ? dayjs(f.value) : null}
                              onChange={(d) =>
                                f.onChange(d?.format("YYYY-MM-DD") ?? "")
                              }
                              className="w-full"
                              format="DD MMM YYYY"
                            />
                          )}
                        />
                      </div>
                      <div>
                        <Label required>Value</Label>
                        <Controller
                          control={control}
                          name={`invoices.${idx}.invoiceValue`}
                          render={({ field: f }) => (
                            <InputNumber
                              {...f}
                              min={0}
                              prefix="₹"
                              className="w-full"
                              placeholder="0.00"
                            />
                          )}
                        />
                      </div>
                      <div>
                        <Label>EBN Number</Label>
                        <Controller
                          control={control}
                          name={`invoices.${idx}.ebnNumber`}
                          render={({ field: f }) => (
                            <Input {...f} placeholder="Optional" />
                          )}
                        />
                      </div>
                      {invoiceFields.length > 1 && (
                        <button
                          className="p-1 mt-5 rounded hover:bg-background text-muted hover:text-red-500 transition-colors"
                          onClick={() => removeInvoice(idx)}
                        >
                          <Trash2 size={15} />
                        </button>
                      )}
                    </div>
                    {invoices?.[idx]?.invoiceValue > 50000 && (
                      <p className="text-xs text-orange-500 mt-2 flex items-center gap-1">
                        <Info size={12} />
                        Invoice value exceeds Rs 50,000 — EBN number may be
                        required
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </Section>
          )}

          {/* Package Details */}
          <Section icon={Box} title="Package Details">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div>
                <Label required>Weight (g)</Label>
                <Controller
                  control={control}
                  name="weight"
                  render={({ field }) => (
                    <InputNumber
                      {...field}
                      min={1}
                      className="w-full"
                      placeholder="e.g. 500"
                    />
                  )}
                />
              </div>
              <div>
                <Label>Length (cm)</Label>
                <Controller
                  control={control}
                  name="length"
                  render={({ field }) => (
                    <InputNumber
                      {...field}
                      min={1}
                      className="w-full"
                      placeholder="e.g. 20"
                    />
                  )}
                />
              </div>
              <div>
                <Label>Breadth (cm)</Label>
                <Controller
                  control={control}
                  name="breadth"
                  render={({ field }) => (
                    <InputNumber
                      {...field}
                      min={1}
                      className="w-full"
                      placeholder="e.g. 15"
                    />
                  )}
                />
              </div>
              <div>
                <Label>Height (cm)</Label>
                <Controller
                  control={control}
                  name="height"
                  render={({ field }) => (
                    <InputNumber
                      {...field}
                      min={1}
                      className="w-full"
                      placeholder="e.g. 10"
                    />
                  )}
                />
              </div>
            </div>
            <div className="flex gap-6 text-xs text-muted mt-1">
              <span>
                Actual: <strong className="text-foreground">{actualWeightKg.toFixed(2)} gm</strong>
              </span>
              <span>
                Volumetric: <strong className="text-foreground">{volumetricWeight.toFixed(2)} gm</strong>
              </span>
              <span>
                Chargeable: <strong className="text-primary">{chargeableWeight.toFixed(2)} gm</strong>
              </span>
            </div>
          </Section>
        </div>

        {/* Right — Summary Sidebar */}
        <div className="w-full lg:w-80 shrink-0">
          <div className="lg:sticky lg:top-4 space-y-4">
            {/* Payment & Charges */}
            <div className="border border-border-light rounded-xl p-4 bg-background space-y-4">
              <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                <CreditCard size={15} className="text-primary" />
                Payment & Charges
              </h3>

              <div>
                <Label required>Order Amount</Label>
                <Controller
                  control={control}
                  name="orderAmount"
                  render={({ field }) => (
                    <InputNumber
                      {...field}
                      min={0}
                      prefix="₹"
                      className="w-full"
                      readOnly
                      placeholder="Auto-calculated from products"
                    />
                  )}
                />
                <p className="text-xs text-muted mt-1">
                  Products total {formatCurrency(productTotal)}
                  {(transactionFee || 0) > 0 && ` + fee ${formatCurrency(transactionFee || 0)}`}
                  {(discount || 0) > 0 && ` − discount ${formatCurrency(discount || 0)}`}
                </p>
              </div>

              {paymentType === "cod" && (
                <>
                  <div>
                    <Label required>COD Amount</Label>
                    <Controller
                      control={control}
                      name="codAmount"
                      render={({ field }) => (
                        <InputNumber
                          {...field}
                          min={0}
                          prefix="₹"
                          className="w-full"
                          placeholder="Amount to collect on delivery"
                        />
                      )}
                    />
                  </div>
                  <div>
                    <Label>Prepaid Amount</Label>
                    <Controller
                      control={control}
                      name="prepaidAmount"
                      render={({ field }) => (
                        <InputNumber
                          {...field}
                          min={0}
                          prefix="₹"
                          className="w-full"
                          placeholder="Already paid online"
                        />
                      )}
                    />
                  </div>
                </>
              )}

              <div>
                <Label>Transaction Fee</Label>
                <Controller
                  control={control}
                  name="transactionFee"
                  render={({ field }) => (
                    <InputNumber
                      {...field}
                      min={0}
                      prefix="₹"
                      className="w-full"
                      placeholder="0.00"
                    />
                  )}
                />
              </div>

              <div>
                <Label>Discount</Label>
                <Controller
                  control={control}
                  name="discount"
                  render={({ field }) => (
                    <InputNumber
                      {...field}
                      min={0}
                      prefix="₹"
                      className="w-full"
                      placeholder="0.00"
                    />
                  )}
                />
              </div>

              <div>
                <Label>Rate Override</Label>
                <Controller
                  control={control}
                  name="manualRateOverride"
                  render={({ field }) => (
                    <InputNumber
                      {...field}
                      min={0}
                      prefix="₹"
                      placeholder="Use rate card"
                      className="w-full"
                    />
                  )}
                />
                <p className="text-xs text-muted mt-1">
                  Leave empty to use the configured rate card
                </p>
              </div>
            </div>

            {/* Order Summary */}
            <div className="border border-border-light rounded-xl p-4 bg-background space-y-3">
              <h3 className="text-sm font-semibold text-foreground">
                Order Summary
              </h3>

              <div className="space-y-2 text-sm">
                <SummaryRow
                  label="Order Type"
                  value={
                    <span
                      className={`px-2 py-0.5 rounded text-xs font-medium ${orderType === "B2B" ? "bg-blue-500/10 text-blue-600" : "bg-purple-500/10 text-purple-600"}`}
                    >
                      {orderType}
                    </span>
                  }
                />
                <SummaryRow
                  label="Payment"
                  value={
                    <span
                      className={`px-2 py-0.5 rounded text-xs font-medium ${paymentType === "cod" ? "bg-orange-500/10 text-orange-600" : "bg-emerald-500/10 text-emerald-600"}`}
                    >
                      {paymentType.toUpperCase()}
                    </span>
                  }
                />
                <SummaryRow
                  label="Products"
                  value={`${products.length} item(s)`}
                />
                <SummaryRow
                  label="Product Total"
                  value={formatCurrency(productTotal)}
                />
                <SummaryRow
                  label="Chargeable Weight"
                  value={`${chargeableWeight.toFixed(2)} gm`}
                />
                {(discount ?? 0) > 0 && (
                  <SummaryRow
                    label="Discount"
                    value={`-${formatCurrency(discount!)}`}
                    className="text-emerald-600"
                  />
                )}
                {(transactionFee ?? 0) > 0 && (
                  <SummaryRow
                    label="Transaction Fee"
                    value={`+${formatCurrency(transactionFee!)}`}
                  />
                )}

                <div className="border-t border-border-light pt-2 mt-2">
                  <SummaryRow
                    label="Order Amount"
                    value={formatCurrency(
                      orderAmount || productTotal,
                    )}
                    bold
                  />
                </div>
              </div>
            </div>

            {/* Submit */}
            <Tooltip
              title={
                !userId
                  ? "Please select a user"
                  : !pickupAddressId
                    ? "Please select a pickup address"
                    : undefined
              }
            >
              <Button
                type="primary"
                size="large"
                icon={<Package size={16} />}
                onClick={handleSubmit(onSubmit)}
                loading={createOrder.isPending}
                disabled={!userId || !pickupAddressId}
                block
              >
                Create Order
              </Button>
            </Tooltip>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Helper components ────────────────────────────────────────────────────────

function Section({
  icon: Icon,
  title,
  action,
  children,
}: {
  icon: React.ComponentType<{ size?: number | string; className?: string }>;
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="border border-border-light rounded-xl p-4 bg-background space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
          <Icon size={15} className="text-primary" />
          {title}
        </h3>
        {action}
      </div>
      {children}
    </div>
  );
}

function Label({
  children,
  required,
}: {
  children: React.ReactNode;
  required?: boolean;
}) {
  return (
    <label className="block text-xs font-medium text-muted mb-1.5">
      {children}
      {required && <span className="text-red-400 ml-0.5">*</span>}
    </label>
  );
}

function SummaryRow({
  label,
  value,
  bold,
  className,
}: {
  label: string;
  value: React.ReactNode;
  bold?: boolean;
  className?: string;
}) {
  return (
    <div
      className={`flex items-center justify-between ${bold ? "font-semibold" : ""} ${className ?? ""}`}
    >
      <span className="text-muted">{label}</span>
      <span className="text-foreground">{value}</span>
    </div>
  );
}
