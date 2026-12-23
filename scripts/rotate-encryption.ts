/**
 * Re-encrypts stored Groq credentials with the current APP_ENCRYPTION_KEY.
 *
 * 1. Move the old key to APP_ENCRYPTION_PREVIOUS_KEYS as "<oldId>:<oldKey>".
 * 2. Set the new APP_ENCRYPTION_KEY and a new APP_ENCRYPTION_KEY_ID.
 * 3. npm run keys:rotate
 * 4. Once it reports 0 remaining, remove the old key from APP_ENCRYPTION_PREVIOUS_KEYS.
 */
import "./_bootstrap";
import mongoose from "mongoose";
import { connectToDatabase } from "@/infrastructure/database/mongodb";
import { GroqCredential } from "@/infrastructure/database/models/GroqCredential";
import { currentKeyId, decrypt, encrypt } from "@/lib/crypto/encryption";

async function main() {
  await connectToDatabase();
  const keyId = currentKeyId();
  const stale = await GroqCredential.find({ "encryptedKey.version": { $ne: keyId } }).select("+encryptedKey");
  let rotated = 0;
  for (const credential of stale) {
    credential.encryptedKey = encrypt(decrypt(credential.encryptedKey));
    await credential.save();
    rotated++;
  }
  const remaining = await GroqCredential.countDocuments({ "encryptedKey.version": { $ne: keyId } });
  console.log(`Re-encrypted ${rotated} credential(s) with key '${keyId}'. Remaining on old keys: ${remaining}.`);
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
