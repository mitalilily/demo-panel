import { Modal, Form, Input, message } from "antd";
import { useAddSinglePincode } from "../queries";
import { regex } from "@/lib/constants";

interface Props {
  open: boolean;
  onClose: () => void;
  courierId: string;
}

export default function AddPincodeModal({ open, onClose, courierId }: Props) {
  const [form] = Form.useForm();
  const addSingle = useAddSinglePincode();

  function handleSubmit() {
    form.validateFields().then((values) => {
      addSingle.mutate(
        { courierId, pincode: values.pincode },
        {
          onSuccess: () => {
            message.success("Pincode added successfully");
            handleClose();
          },
        },
      );
    });
  }

  function handleClose() {
    form.resetFields();
    onClose();
  }

  return (
    <Modal
      title="Add Pincode"
      open={open}
      onCancel={handleClose}
      onOk={handleSubmit}
      confirmLoading={addSingle.isPending}
      okText="Add Pincode"
      width={400}
      destroyOnClose
    >
      <Form
        form={form}
        layout="vertical"
        className="pt-2"
      >
        <Form.Item
          name="pincode"
          label="Pincode"
          rules={[
            { required: true, message: "Pincode is required" },
            {
              pattern: regex.pincode,
              message: "Pincode must be exactly 6 digits",
            },
          ]}
        >
          <Input placeholder="e.g. 110001" maxLength={6} />
        </Form.Item>
      </Form>
    </Modal>
  );
}
