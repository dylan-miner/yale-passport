// Manual events sync — tsx scripts/sync-yaa-events.ts
// Pulls the YAA central calendar plus regional club sites (Squarespace JSON).
import { syncYaaEvents, syncClubEvents } from "../src/lib/yaa/sync";

async function main() {
  const yaa = await syncYaaEvents();
  console.log(
    `YAA: ${yaa.pages} pages, ${yaa.fetched} fetched, ` +
      `${yaa.upserted} upserted, ${yaa.swept} stale removed`,
  );
  for (const c of await syncClubEvents()) {
    console.log(
      `${c.source}: ${c.fetched} fetched, ${c.upserted} upserted, ${c.swept} stale removed`,
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
