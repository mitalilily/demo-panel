import { useForm, FormProvider } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Modal } from "antd";
import { Loader2, Pencil } from "lucide-react";

import { orderFormSchema, type OrderFormValues } from "@/schemas/orderSchema";
import { calcSubtotal } from "@/utils/orderHelpers";
import { normalizeQuantity, totalDeadWeightKg } from "@/utils/b2bBoxes";
import { useUpdateOrder } from "@/queries/useOrders";
import type { Order } from "@/lib/ordersTypes";
import {
  OrderDetailsSection,
  DeliveryDetailsSection,
  ProductsSection,
  PackageDetailsSection,
  B2bPackagesSection,
  InvoiceDetailsSection,
} from "@/components/orders";

function orderToFormValues(order: Order): OrderFormValues {
  return {
    orderType: order.orderType,
    shipmentFlow: order.shipmentFlow ?? "forward",
    orderId: order.orderId,
    orderDate: order.createdAt.slice(0, 10),
    paymentType: order.paymentType,
    buyerName: order.deliveryAddress.contactName,
    buyerPhone: order.deliveryAddress.phone,
    buyerEmail: order.deliveryAddress.email ?? "",
    pincode: order.deliveryAddress.pincode,
    city: order.deliveryAddress.city,
    state: order.deliveryAddress.state,
    address: order.deliveryAddress.addressLine1,
    companyName: order.companyName ?? "",
    gstin: order.companyGst ?? "",
    products: order.products.map((p) => ({
      name: p.name,
      unitPrice: p.unitPrice,
      quantity: p.quantity,
      description: undefined,
      taxRate: p.taxRate,
      hsn: p.hsn,
    })),
    weight: order.weight,
    length: order.length,
    breadth: order.breadth,
    height: order.height,
    transactionFee: 0,
    discount: 0,
    prepaidAmount: 0,
    pickupAddressId: order.pickupAddressId,
    preferredPickupDate: new Date().toISOString().slice(0, 10),
    preferredPickupTime: "10:00",
    selectedCourierId: order.courierId,
    packages: order.packages?.map((p) => ({
      boxId: p.boxId,
      quantity: p.quantity ?? 1,
      weight: p.weight,
      length: p.length,
      breadth: p.breadth,
      height: p.height,
    })),
    invoices: order.invoices?.map((inv) => ({
      invoiceNumber: inv.invoiceNumber,
      invoiceDate: inv.invoiceDate,
      invoiceValue: inv.invoiceValue,
      ebnNumber: inv.ebn ?? "",
      ebnExpiry: inv.ebnExpiry ?? "",
      invoiceFile: null,
    })),
  };
}

interface EditOrderModalProps {
  order: Order;
  open: boolean;
  onClose: () => void;
}

export function EditOrderModal({ order, open, onClose }: EditOrderModalProps) {
  const updateOrder = useUpdateOrder();

  const methods = useForm<OrderFormValues>({
    resolver: zodResolver(orderFormSchema),
    defaultValues: orderToFormValues(order),
    mode: "onBlur",
  });

  const { handleSubmit, watch, formState: { isSubmitting } } = methods;
  const currentOrderType = watch("orderType");

  const onSubmit = async (data: OrderFormValues) => {
    const subtotal = calcSubtotal(data.products);
    const totalOrderValue = subtotal + (data.transactionFee ?? 0) - (data.discount ?? 0);
    const codAmount =
      data.paymentType === "cod"
        ? Math.max(totalOrderValue - (data.prepaidAmount ?? 0), 0)
        : 0;

    let topWeight = data.weight ?? 0;
    let topLength = data.length ?? 0;
    let topBreadth = data.breadth ?? 0;
    let topHeight = data.height ?? 0;
    if (data.orderType === "B2B" && data.packages && data.packages.length > 0) {
      topWeight = Math.ceil(totalDeadWeightKg(data.packages) * 1000);
      topLength = Math.max(...data.packages.map((p) => p.length ?? 0));
      topBreadth = Math.max(...data.packages.map((p) => p.breadth ?? 0));
      topHeight = Math.max(...data.packages.map((p) => p.height ?? 0));
    }

    const payload: Record<string, unknown> = {
      paymentType: data.paymentType,
      shipmentFlow: data.shipmentFlow,
      buyerName: data.buyerName,
      buyerPhone: data.buyerPhone,
      buyerEmail: data.buyerEmail || undefined,
      address: data.address,
      city: data.city,
      state: data.state,
      pincode: data.pincode,
      products: data.products,
      weight: topWeight,
      length: topLength,
      breadth: topBreadth,
      height: topHeight,
      orderAmount: totalOrderValue,
      codAmount,
    };

    if (data.orderType === "B2B") {
      payload.companyName = data.companyName;
      payload.companyGst = data.gstin || undefined;
      payload.packages = data.packages?.map((p, i) => ({
        boxId: p.boxId || `BOX-${i + 1}`,
        quantity: normalizeQuantity(p.quantity),
        weight: p.weight ?? 0,
        length: p.length ?? 0,
        breadth: p.breadth ?? 0,
        height: p.height ?? 0,
      }));
      payload.invoices = data.invoices?.map((inv) => ({
        invoiceNumber: inv.invoiceNumber,
        invoiceDate: inv.invoiceDate,
        invoiceValue: inv.invoiceValue,
        ebn: inv.ebnNumber || undefined,
        ebnExpiry: inv.ebnExpiry || undefined,
        fileUrl: (inv as any).fileUrl,
      }));
    }

    try {
      await updateOrder.mutateAsync({ id: order._id, data: payload });
      onClose();
    } catch {
      // Error handled by mutation onError
    }
  };

  const isLoading = isSubmitting || updateOrder.isPending;

  return (
    <Modal
      open={open}
      onCancel={onClose}
      title={
        <div className="flex items-center gap-2">
          <Pencil className="w-4 h-4 text-primary" />
          <span className="text-sm font-bold text-foreground">Edit Order — {order.orderId}</span>
        </div>
      }
      footer={null}
      width={780}
      styles={{ body: { maxHeight: "70vh", overflowY: "auto", padding: "16px 24px" } }}
      destroyOnClose
    >
      <FormProvider {...methods}>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <OrderDetailsSection />
          <DeliveryDetailsSection />
          <ProductsSection />
          {currentOrderType === "B2B" ? <B2bPackagesSection /> : <PackageDetailsSection />}
          <InvoiceDetailsSection />

          <div className="flex justify-end gap-3 pt-2 border-t border-border-light sticky bottom-0 bg-background pb-1">
            <button
              type="button"
              onClick={onClose}
              disabled={isLoading}
              className="px-5 py-2.5 rounded-xl text-sm font-semibold text-muted border border-border-light hover:text-foreground hover:border-foreground/20 transition-all disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isLoading}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold text-white bg-primary hover:bg-primary/90 shadow-sm shadow-primary/20 transition-all disabled:opacity-60"
            >
              {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Pencil className="w-4 h-4" />}
              Update Order
            </button>
          </div>
        </form>
      </FormProvider>
    </Modal>
  );
}
