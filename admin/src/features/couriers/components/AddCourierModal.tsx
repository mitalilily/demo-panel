import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Modal, Form, Input, Select, message, Button } from "antd";
import { ArrowRight } from "lucide-react";
import { useCreateCourier } from "../queries";
import { useServiceProviders } from "../../service-providers/queries";

interface Props {
  open: boolean;
  onClose: () => void;
}

export default function AddCourierModal({ open, onClose }: Props) {
  const [form] = Form.useForm();
  const navigate = useNavigate();
  const createCourier = useCreateCourier();
  const { data: spData } = useServiceProviders();
  const providers = spData?.providers ?? [];

  // Holds the newly created manual courier ID for the success state
  const [createdManualCourierId, setCreatedManualCourierId] = useState<string | null>(null);

  const courierType = Form.useWatch("courierType", form);
  const isManual = courierType === "manual";

  function handleSubmit() {
    form.validateFields().then((values) => {
      createCourier.mutate(
        {
          name: values.name,
          serviceProvider: isManual ? "manual" : values.serviceProvider,
          courierType: values.courierType,
          businessType: [values.businessType],
        },
        {
          onSuccess: (result) => {
            message.success("Courier added successfully");
            if (isManual) {
              setCreatedManualCourierId(result.id);
            } else {
              handleClose();
            }
          },
        },
      );
    });
  }

  function handleClose() {
    form.resetFields();
    setCreatedManualCourierId(null);
    onClose();
  }

  function handleGoToManualServiceability() {
    const courierId = createdManualCourierId;
    handleClose();
    navigate(`/manual-serviceability?courierId=${courierId}`);
  }

  // Success state after manual courier creation
  if (createdManualCourierId) {
    return (
      <Modal
        title="Courier Created"
        open={open}
        onCancel={handleClose}
        footer={
          <div className="flex justify-end gap-2">
            <Button onClick={handleClose}>Close</Button>
            <Button
              type="primary"
              icon={<ArrowRight size={14} />}
              onClick={handleGoToManualServiceability}
            >
              Configure Serviceability
            </Button>
          </div>
        }
        width={480}
      >
        <div className="py-4 space-y-3">
          <p className="text-sm text-foreground">
            Your manual courier has been created successfully.
          </p>
          <div className="px-3 py-2.5 rounded-lg border border-border-light bg-background-elevated">
            <p className="text-xs text-muted">
              Next step: configure zones, pincodes, and rates so this courier
              can serve orders.
            </p>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      title="Add Courier"
      open={open}
      onCancel={handleClose}
      onOk={handleSubmit}
      confirmLoading={createCourier.isPending}
      okText="Add Courier"
      width={480}
      destroyOnClose
    >
      <Form
        form={form}
        layout="vertical"
        className="pt-2"
        initialValues={{
          courierType: "delivery",
          businessType: "b2c",
        }}
      >
        <Form.Item
          name="courierType"
          label="Courier Type"
          rules={[{ required: true, message: "Courier type is required" }]}
        >
          <Select
            placeholder="Select type"
            options={[
              { label: "Delivery (API-integrated)", value: "delivery" },
              { label: "Manual (self-managed)", value: "manual" },
            ]}
          />
        </Form.Item>

        <Form.Item
          name="name"
          label="Courier Name"
          rules={[{ required: true, message: "Courier name is required" }]}
        >
          <Input
            placeholder={
              isManual
                ? "e.g. My Local Courier"
                : "e.g. Surface Service"
            }
          />
        </Form.Item>

        {!isManual && (
          <Form.Item
            name="serviceProvider"
            label="Service Provider"
            rules={[
              {
                required: !isManual,
                message: "Service provider is required for delivery couriers",
              },
            ]}
          >
            <Select
              showSearch
              placeholder="Select a provider"
              filterOption={(input, option) =>
                (option?.label ?? "")
                  .toLowerCase()
                  .includes(input.toLowerCase())
              }
              options={providers.map((p) => ({
                label: p.displayName,
                value: p.serviceProvider,
              }))}
            />
          </Form.Item>
        )}

        <Form.Item
          name="businessType"
          label="Business Type"
          rules={[
            { required: true, message: "Business type is required" },
          ]}
        >
          <Select
            placeholder="Select business type"
            options={[
              { label: "B2C", value: "b2c" },
              { label: "B2B", value: "b2b" },
            ]}
          />
        </Form.Item>
      </Form>
    </Modal>
  );
}
