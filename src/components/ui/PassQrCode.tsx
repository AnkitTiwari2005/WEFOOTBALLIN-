"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";

interface PassQrCodeProps {
  value: string;
  size?: number;
  className?: string;
}

/**
 * Generates an actual high-contrast scannable QR code client-side using `qrcode`.
 * Works offline at low-signal turfs and never broken-links for guest/demo passes.
 */
export function PassQrCode({ value, size = 140, className = "" }: PassQrCodeProps) {
  const [dataUrl, setDataUrl] = useState<string>("");

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(value, {
      width: size * 2,
      margin: 1,
      errorCorrectionLevel: "M",
      color: {
        dark: "#080b09",
        light: "#F2EEE3",
      },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl("");
      });
    return () => {
      active = false;
    };
  }, [value, size]);

  if (!dataUrl) {
    return (
      <div
        style={{ width: size, height: size }}
        className={`flex items-center justify-center rounded-lg bg-[#F2EEE3] font-mono text-[10px] text-[#080b09] ${className}`}
      >
        QR...
      </div>
    );
  }

  return (
    <img
      src={dataUrl}
      alt={`Scannable QR pass for ${value}`}
      width={size}
      height={size}
      className={`block rounded-md ${className}`}
    />
  );
}
