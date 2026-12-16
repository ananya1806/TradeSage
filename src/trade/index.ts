import { getDb } from "@/db";
import { handleEvent } from "./handler";

/** Lambda entry point. Built into a single file by infra/deploy.sh. */
export const handler = async (event: unknown) => handleEvent(await getDb(), event);
