import { json } from "@sveltejs/kit";
import {
  foodcourtAuthErrorResponse,
  resolveEatRightSessionFromEvent,
} from "#lib/server/eatright.ts";
import { getAccountSummary } from "#lib/server/eatright-data.ts";
import { DEV_MODE } from "#lib/server/dev.ts";

export async function GET(event) {
  if (DEV_MODE) {
    return json({
      name: "Dev User",
      userid: "DEVUSER",
      walletBalance: "250.00",
      outlets: [
        { id: 1, name: "Momo's Kitchen", shopNo: 1, isClosed: false },
        { id: 2, name: "Fish Fry Center", shopNo: 2, isClosed: false },
      ],
    });
  }

  const session = await resolveEatRightSessionFromEvent(event);
  if (!session.ok) {
    return session.response;
  }

  const { reauthenticated } = session;

  try {
    return json({
      ...(await getAccountSummary(session)),
      reauthenticated,
    });
  } catch (error) {
    console.error(error);
    const authError = foodcourtAuthErrorResponse(event, error);
    if (authError) return authError;

    return json(
      {
        error: "Failed to load account from the Foodcourt API",
      },
      {
        status: 500,
      },
    );
  }
}
