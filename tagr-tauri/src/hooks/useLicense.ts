import { useEffect, useState } from "react";
import {
  licenseSnapshot,
  loadLicense,
  subscribeLicense,
  type LicenseStatus,
} from "../lib/license";

export function useLicense() {
  const [status, setStatus] = useState<LicenseStatus | null>(() => licenseSnapshot());

  useEffect(() => {
    const sync = () => setStatus(licenseSnapshot());
    const stop = subscribeLicense(sync);
    void loadLicense().then(sync);
    return () => {
      stop();
    };
  }, []);

  return status;
}
