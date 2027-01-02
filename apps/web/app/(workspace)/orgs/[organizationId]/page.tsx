"use client";

import { useSearchParams } from "next/navigation";

import { OrganizationSettings } from "../../../organization-settings";
import { Today } from "../../../today";

export default function OrganizationPage() {
  return useSearchParams().has("settings") ? <OrganizationSettings /> : <Today />;
}
