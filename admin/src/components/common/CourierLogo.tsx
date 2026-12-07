import { useState } from "react";
import { Truck } from "lucide-react";

interface CourierLogoProps {
  logo: string | null | undefined;
  name: string;
  size?: "sm" | "md" | "lg";
}

const sizeClass = {
  sm: "w-7 h-7",
  md: "w-9 h-9",
  lg: "w-11 h-11",
};

export default function CourierLogo({ logo, name, size = "md" }: CourierLogoProps) {
  const [failed, setFailed] = useState(false);
  const showFallback = !logo || failed;

  return (
    <div
      className={`${sizeClass[size]} rounded-lg border border-border-light bg-white flex items-center justify-center overflow-hidden shrink-0`}
    >
      {showFallback ? (
        <Truck className="w-3.5 h-3.5 text-muted" />
      ) : (
        <img
          src={logo!}
          alt={name}
          className="w-full h-full object-contain p-0.5"
          onError={() => setFailed(true)}
        />
      )}
    </div>
  );
}
