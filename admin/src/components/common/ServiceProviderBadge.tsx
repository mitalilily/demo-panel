import { Tag } from "antd";
import { getSpVariant } from "@/lib/constants";

interface ServiceProviderBadgeProps {
  slug: string;
  label?: string;
}

/**
 * Consistent color-coded badge for service providers.
 * Uses Ant Design Tag with per-provider color variants.
 */
export default function ServiceProviderBadge({ slug }: ServiceProviderBadgeProps) {
  const variant = getSpVariant(slug);

  return (
    <Tag bordered={false} color={variant.color}>
      {variant.label}
    </Tag>
  );
}
