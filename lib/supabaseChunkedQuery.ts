import { supabase } from "@/lib/supabaseClient";

/** Keep PostgREST `.in()` URLs under gateway limits (~8–16KB). */
export const SUPABASE_IN_CHUNK_SIZE = 80;
/** PostgREST default max rows per response. */
export const SUPABASE_PAGE_SIZE = 1000;

export function chunkIds<T>(ids: T[], size = SUPABASE_IN_CHUNK_SIZE): T[][] {
  if (ids.length === 0) return [];
  const chunks: T[][] = [];
  for (let i = 0; i < ids.length; i += size) {
    chunks.push(ids.slice(i, i + size));
  }
  return chunks;
}

type OrderOption = {
  column: string;
  ascending?: boolean;
  nullsFirst?: boolean;
};

type FetchError = { message: string } | null;

/**
 * Fetch all rows matching `.in(column, ids)`, chunking IDs and paginating
 * past the PostgREST 1000-row default so large program hierarchies don't 400.
 */
export async function fetchAllByInFilter<T>(
  table: string,
  column: string,
  ids: string[],
  select = "*",
  orders: OrderOption[] = [],
): Promise<{ data: T[]; error: string | null }> {
  if (ids.length === 0) return { data: [], error: null };

  const rows: T[] = [];

  for (const idChunk of chunkIds(ids)) {
    let from = 0;
    for (;;) {
      let query = supabase
        .from(table)
        .select(select)
        .in(column, idChunk)
        .range(from, from + SUPABASE_PAGE_SIZE - 1);

      for (const order of orders) {
        query = query.order(order.column, {
          ascending: order.ascending ?? true,
          nullsFirst: order.nullsFirst,
        });
      }

      const { data, error } = (await query) as {
        data: T[] | null;
        error: FetchError;
      };

      if (error) return { data: [], error: error.message };

      const batch = data || [];
      rows.push(...batch);
      if (batch.length < SUPABASE_PAGE_SIZE) break;
      from += SUPABASE_PAGE_SIZE;
    }
  }

  return { data: rows, error: null };
}

/**
 * Fetch all rows for one athlete column, paginating past the 1000-row default.
 */
export async function fetchAllByAthleteId<T>(
  table: string,
  athleteId: string,
  select = "*",
  orders: OrderOption[] = [],
): Promise<{ data: T[]; error: string | null }> {
  const rows: T[] = [];
  let from = 0;

  for (;;) {
    let query = supabase
      .from(table)
      .select(select)
      .eq("athlete_id", athleteId)
      .range(from, from + SUPABASE_PAGE_SIZE - 1);

    for (const order of orders) {
      query = query.order(order.column, {
        ascending: order.ascending ?? true,
        nullsFirst: order.nullsFirst,
      });
    }

    const { data, error } = (await query) as {
      data: T[] | null;
      error: FetchError;
    };

    if (error) return { data: [], error: error.message };

    const batch = data || [];
    rows.push(...batch);
    if (batch.length < SUPABASE_PAGE_SIZE) break;
    from += SUPABASE_PAGE_SIZE;
  }

  return { data: rows, error: null };
}
