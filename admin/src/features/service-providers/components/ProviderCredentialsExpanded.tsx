import { useEffect, useMemo, useState } from "react";
import { Form, Input, Button, Switch, Spin, Typography, message, Alert, Select, Tag } from "antd";
import { Eye, EyeOff, Save, ShieldCheck, Link2, Trash2, Webhook } from "lucide-react";
import {
  useProviderCredentials,
  useUpdateCredentials,
  useUpdateProvider,
  useEkartWebhooks,
  useRegisterEkartWebhook,
} from "../queries";
import type {
  ProviderListItem,
  CredentialFieldDef,
  CredentialBlock,
} from "../types";
import { COMMON_FIELD_PRESETS, resolveBlockData } from "../config";

const { Text } = Typography;

const EKART_SLUGS = ["ekart", "ekart_1kg", "ekart_surface"];

interface Props {
  provider: ProviderListItem;
}

export default function ProviderCredentialsExpanded({ provider }: Props) {
  const { data: creds, isLoading } = useProviderCredentials(provider.id);
  const updateCreds = useUpdateCredentials();
  const updateProvider = useUpdateProvider();
  const isEkart = EKART_SLUGS.includes(provider.serviceProvider);
  const { data: webhookData, isLoading: webhooksLoading } = useEkartWebhooks(provider.id, isEkart);
  const registerWebhook = useRegisterEkartWebhook();

  function handleSave(type: "b2c" | "b2b", credentials: Record<string, string>) {
    updateCreds.mutate(
      { id: provider.id, type, credentials },
      { onSuccess: () => message.success(`${type.toUpperCase()} credentials updated`) },
    );
  }

  function handleToggleSameAsB2c(checked: boolean) {
    updateProvider.mutate(
      { id: provider.id, b2bSameAsB2c: checked },
      {
        onSuccess: () =>
          message.success(checked ? "B2B now uses B2C credentials" : "B2B credentials unlinked"),
      },
    );
  }

  if (isLoading) {
    return (
      <div className="flex justify-center py-10">
        <Spin />
      </div>
    );
  }

  if (!creds) {
    return <Alert type="error" message="Could not load credentials" />;
  }

  const isSameAsB2c = creds.b2b.sameAsB2c ?? provider.b2b.sameAsB2c ?? false;
  const hasB2bFields = creds.b2b.fields.length > 0;

  const demopanelWebhookUrl = webhookData?.webhookUrl ?? `${window.location.origin}/api/courier-webhooks/ekart`;
  const registeredWebhook = webhookData?.webhooks?.find((w) => w.url === demopanelWebhookUrl);

  function handleRegisterWebhook() {
    registerWebhook.mutate(provider.id, {
      onSuccess: (data) => {
        if (data.alreadyExists) {
          message.info("Webhook is already registered on Ekart");
        } else {
          message.success("Webhook registered successfully on Ekart");
        }
      },
      onError: (err: unknown) => {
        const msg = err instanceof Error ? err.message : "Webhook registration failed";
        message.error(msg);
      },
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <div className={`grid grid-cols-1 ${hasB2bFields ? "lg:grid-cols-2" : ""} gap-4`}>
        <CredentialCard
          icon={<ShieldCheck size={14} className="text-emerald-600" />}
          iconBg="bg-emerald-50"
          title={`${provider.displayName} Credentials`}
          description={creds.b2c.description}
          block={creds.b2c}
          onSave={(values) => handleSave("b2c", values)}
          saving={updateCreds.isPending}
          label="B2C"
        />

        {hasB2bFields && (
          <CredentialCard
            icon={<ShieldCheck size={14} className="text-primary" />}
            iconBg="bg-primary-bg"
            title="B2B (LTL) Credentials"
            description={creds.b2b.description}
            block={creds.b2b}
            onSave={(values) => handleSave("b2b", values)}
            saving={updateCreds.isPending}
            label="B2B"
            linkedToggle={{
              checked: isSameAsB2c,
              loading: updateProvider.isPending,
              onChange: handleToggleSameAsB2c,
            }}
          />
        )}
      </div>

      {isEkart && (
        <div className="border border-border-light rounded-xl p-5 bg-background-elevated">
          <div className="flex items-center gap-2.5 mb-4 pb-3 border-b border-border-light">
            <div className="w-7 h-7 rounded-lg bg-blue-50 flex items-center justify-center">
              <Webhook size={14} className="text-blue-600" />
            </div>
            <div>
              <Text strong className="text-sm !text-foreground">Webhook Registration</Text>
              <Text className="text-muted block text-xs leading-tight">
                Register SearchCraft as a webhook receiver on this Ekart account for real-time tracking updates
              </Text>
            </div>
          </div>

          {webhooksLoading ? (
            <Spin size="small" />
          ) : (
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-3 p-3 rounded-lg bg-surface-muted">
                <div className="flex flex-col gap-0.5 min-w-0">
                  <Text className="text-xs text-muted font-medium uppercase tracking-wide">Webhook URL</Text>
                  <Text className="text-xs text-foreground font-mono truncate">{demopanelWebhookUrl}</Text>
                </div>
                {registeredWebhook ? (
                  <Tag color="green" className="shrink-0">Registered</Tag>
                ) : (
                  <Tag color="default" className="shrink-0">Not registered</Tag>
                )}
              </div>

              {registeredWebhook && (
                <div className="flex gap-2 flex-wrap">
                  {(registeredWebhook.topics as string[] | undefined)?.map((t) => (
                    <Tag key={t} color="blue" className="text-xs">{t}</Tag>
                  ))}
                  <Tag color={registeredWebhook.active ? "green" : "default"} className="text-xs">
                    {registeredWebhook.active ? "Active" : "Inactive"}
                  </Tag>
                </div>
              )}

              {!registeredWebhook && (
                <Button
                  type="primary"
                  icon={<Webhook size={14} />}
                  size="small"
                  loading={registerWebhook.isPending}
                  onClick={handleRegisterWebhook}
                  className="self-start"
                >
                  Register Webhook on Ekart
                </Button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Self-contained credential card (owns its own form + extra-fields state)
// ---------------------------------------------------------------------------

function CredentialCard({
  icon,
  iconBg,
  title,
  description,
  block,
  onSave,
  saving,
  label,
  linkedToggle,
}: {
  icon: React.ReactNode;
  iconBg: string;
  title: string;
  description: string;
  block: CredentialBlock;
  onSave: (values: Record<string, string>) => void;
  saving: boolean;
  label: string;
  linkedToggle?: {
    checked: boolean;
    loading: boolean;
    onChange: (checked: boolean) => void;
  };
}) {
  const [form] = Form.useForm();
  const [extraFields, setExtraFields] = useState<CredentialFieldDef[]>([]);

  const resolved = useMemo(() => resolveBlockData(block), [block]);

  useEffect(() => {
    setExtraFields(resolved.extraFields);
    form.setFieldsValue(resolved.values);
  }, [resolved, form]);

  const isLinked = linkedToggle?.checked ?? false;

  function handleSave() {
    form.validateFields().then((values) => {
      const filtered: Record<string, string> = {};
      for (const [k, v] of Object.entries(values)) {
        if (typeof v === "string" && v.trim() !== "") {
          filtered[k] = v.trim();
        }
      }
      onSave(filtered);
    });
  }

  function handleRemoveExtra(key: string) {
    setExtraFields((prev) => prev.filter((f) => f.key !== key));
    form.setFieldValue(key, undefined);
  }

  const allKeys = new Set([...block.fields, ...extraFields].map((f) => f.key));
  const availablePresets = COMMON_FIELD_PRESETS.filter((p) => !allKeys.has(p.key));

  return (
    <div className="border border-border-light rounded-xl p-5 bg-background-elevated">
      {/* Header */}
      <div className="flex items-center gap-2.5 mb-4 pb-3 border-b border-border-light">
        <div className={`w-7 h-7 rounded-lg ${iconBg} flex items-center justify-center`}>
          {icon}
        </div>
        <div>
          <Text strong className="text-sm !text-foreground">{title}</Text>
          <Text className="text-muted block text-xs leading-tight">{description}</Text>
        </div>
      </div>

      {/* Optional linked toggle (B2B only) */}
      {linkedToggle && (
        <div className="flex items-center gap-2.5 mb-4 pb-3 border-b border-border-light">
          <Switch
            size="small"
            checked={isLinked}
            onChange={linkedToggle.onChange}
            loading={linkedToggle.loading}
          />
          <Text className="text-xs text-muted">
            Use B2C credentials when B2B credentials are empty
          </Text>
        </div>
      )}

      {/* Body */}
      {isLinked ? (
        <div className="flex items-center gap-2.5 p-3.5 rounded-lg bg-primary-bg">
          <Link2 size={15} className="text-primary shrink-0" />
          <Text className="text-sm text-primary font-medium">
            B2B is linked to B2C credentials
          </Text>
        </div>
      ) : (
        <Form form={form} layout="vertical" className="!mb-0">
          {[...block.fields, ...extraFields].map((field) => {
            const isExtra = !block.fields.some((f) => f.key === field.key);
            return (
              <Form.Item
                key={field.key}
                name={field.key}
                label={
                  <span className="text-xs font-medium text-muted uppercase tracking-wide flex items-center gap-1.5">
                    {field.label}
                    {isExtra && (
                      <button
                        type="button"
                        onClick={() => handleRemoveExtra(field.key)}
                        className="text-red-400 hover:text-red-600 transition-colors cursor-pointer bg-transparent border-none p-0"
                        title="Remove field"
                      >
                        <Trash2 size={11} />
                      </button>
                    )}
                  </span>
                }
                rules={
                  field.required
                    ? [{ required: true, message: `${field.label} is required` }]
                    : []
                }
                className="!mb-3"
              >
                {field.type === "password" ? (
                  <PasswordInput placeholder={`Enter ${field.label.toLowerCase()}`} />
                ) : (
                  <Input placeholder={`Enter ${field.label.toLowerCase()}`} />
                )}
              </Form.Item>
            );
          })}

          {availablePresets.length > 0 && (
            <div className="mb-3">
              <Select
                placeholder="+ Add credential field"
                size="small"
                variant="borderless"
                className="w-full !text-xs"
                value={null}
                onChange={(key) => {
                  const preset = COMMON_FIELD_PRESETS.find((p) => p.key === key);
                  if (preset) setExtraFields((prev) => [...prev, preset]);
                }}
                options={availablePresets.map((p) => ({
                  value: p.key,
                  label: (
                    <span className="text-xs">
                      {p.label}
                      <span className="text-muted ml-1.5">({p.type})</span>
                    </span>
                  ),
                }))}
              />
            </div>
          )}

          <div className="flex justify-end mt-2">
            <Button
              type="primary"
              icon={<Save size={14} />}
              onClick={handleSave}
              loading={saving}
              size="small"
            >
              Save {label}
            </Button>
          </div>
        </Form>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Password input with visibility toggle
// ---------------------------------------------------------------------------

function PasswordInput({
  placeholder,
  ...rest
}: {
  placeholder: string;
  value?: string;
  onChange?: (e: React.ChangeEvent<HTMLInputElement>) => void;
}) {
  const [visible, setVisible] = useState(false);

  return (
    <Input
      {...rest}
      type={visible ? "text" : "password"}
      placeholder={placeholder}
      suffix={
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          className="text-muted hover:text-foreground transition-colors cursor-pointer bg-transparent border-none p-0"
        >
          {visible ? <EyeOff size={14} /> : <Eye size={14} />}
        </button>
      }
    />
  );
}
