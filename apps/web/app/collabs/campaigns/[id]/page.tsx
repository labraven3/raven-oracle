"use client";
import { useParams } from "next/navigation";
import ProtectedCampaigns from "@/components/ProtectedCampaigns";
export default function ProtectedCampaignDetailPage() {
  const params = useParams<{ id: string }>();
  return <ProtectedCampaigns id={params.id} />;
}
