import Image from "next/image";
import logo from "../../../docs/brand/apex-logo.svg";

export function Logo({ className = "h-8" }: { className?: string }) {
  return <Image src={logo} alt="APEX" className={`w-auto ${className}`} priority />;
}
