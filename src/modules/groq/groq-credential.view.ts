import type { IGroqCredential } from "@/infrastructure/database/models/GroqCredential";
import type { IQuotaGroup } from "@/infrastructure/database/models/QuotaGroup";
import { candidateState } from "@/modules/groq/key-rotation";
import type { CredentialView } from "@/modules/groq/groq.types";

type CredentialRow = Pick<
  IGroqCredential,
  | "_id"
  | "label"
  | "maskedKey"
  | "organizationName"
  | "quotaGroupId"
  | "preferredModel"
  | "availableModels"
  | "modelsFetchedAt"
  | "isActive"
  | "isValid"
  | "connectionStatus"
  | "connectionMessage"
  | "lastTestedAt"
  | "lastUsedAt"
  | "cooldownUntil"
  | "cooldownReason"
  | "createdAt"
>;
type GroupRow = Pick<IQuotaGroup, "_id" | "name" | "status" | "resumeAt">;

/** Maps stored credentials to the browser-safe view. Ciphertext and fingerprints never leave the server. */
export function toCredentialViews(credentials: CredentialRow[], groups: GroupRow[], now = new Date()): CredentialView[] {
  const groupById = new Map(groups.map((g) => [g._id.toString(), g]));
  return credentials.map((c) => {
    const group = groupById.get(c.quotaGroupId.toString());
    const state = candidateState(
      {
        id: c._id.toString(),
        isActive: c.isActive,
        isValid: c.isValid,
        cooldownUntil: c.cooldownUntil,
        groupStatus: group?.status ?? "ACTIVE",
        groupResumeAt: group?.resumeAt,
      },
      now
    );
    const resumeCandidates = [c.cooldownUntil, group?.status !== "ACTIVE" ? group?.resumeAt : undefined].filter(
      (d): d is Date => !!d && d > now
    );
    return {
      id: c._id.toString(),
      label: c.label,
      maskedKey: c.maskedKey,
      organizationName: c.organizationName,
      quotaGroupId: c.quotaGroupId.toString(),
      quotaGroupName: group?.name,
      preferredModel: c.preferredModel,
      availableModels: c.availableModels,
      modelsFetchedAt: c.modelsFetchedAt,
      isActive: c.isActive,
      isValid: c.isValid,
      connectionStatus: c.connectionStatus,
      connectionMessage: c.connectionMessage,
      lastTestedAt: c.lastTestedAt,
      lastUsedAt: c.lastUsedAt,
      state,
      resumeAt: resumeCandidates.length ? new Date(Math.max(...resumeCandidates.map((d) => d.getTime()))) : undefined,
      cooldownReason: c.cooldownUntil && c.cooldownUntil > now ? c.cooldownReason : undefined,
      createdAt: c.createdAt,
    };
  });
}
