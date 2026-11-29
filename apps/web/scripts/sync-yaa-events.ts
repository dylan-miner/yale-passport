// Manual YAA events sync — tsx scripts/sync-yaa-events.ts
import { syncYaaEvents } from "../src/lib/yaa/sync";

async function main() {
  const result = await syncYaaEvents();
  console.log(
    `YAA sync: ${result.pages} pages, ${result.fetched} fetched, ` +
      `${result.upserted} upserted, ${result.swept} stale removed`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
