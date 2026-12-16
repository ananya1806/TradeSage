import { getDb } from "@/db";
import { handleJobEvent } from "./handler";

/** Lambda entry point for scheduled jobs. Built into a single file by infra/deploy.sh. */
export const handler = async (event: unknown) => handleJobEvent(await getDb(), event);
