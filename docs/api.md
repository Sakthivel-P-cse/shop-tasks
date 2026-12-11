# Connecting other software

Create a key in the portal under **API keys**. It is shown once. Choose only the access the other program needs.

Send it with every request. Replace `https://tasks.example.com` with your server.

```bash
export KEY="paste-your-key"
export SERVER="https://tasks.example.com"
```

## Read tasks (`tasks:read`)

```bash
curl -H "Authorization: Bearer $KEY" "$SERVER/api/v1/ext/runs?date=2026-12-11"
```

Returns `{"runs": [{"id", "date", "status", "dueAt", "submittedAt", "reviewedAt", "task", "site", "assignee"}]}`.

## Read people (`users:read`)

```bash
curl -H "Authorization: Bearer $KEY" "$SERVER/api/v1/ext/users"
```

## Send bills (`bills:write`)

A CSV file. Times are Indian time. Add the four `delivery*` columns to create delivery tasks.

```bash
cat > bills.csv <<'CSV'
externalId,site,billingUserId,amount,discount,type,billedAt,paymentMode
B-1001,Shop A,U-1,450.00,0,SALE,2026-12-11 14:30,CASH
CSV
curl -H "Authorization: Bearer $KEY" -H "content-type: text/csv" --data-binary @bills.csv "$SERVER/api/v1/ext/bills"
```

`type` is `SALE`, `CANCELLED` or `REFUND`. `paymentMode` is `CASH` or `OTHER`. Sending the same file again adds nothing.

## Be told when something happens (webhooks)

Events: `task.submitted`, `task.approved`, `delivery.updated`, `ticket.updated`.

The portal has no screen for this yet. While signed in to the portal as an admin, run this in the browser console, and save the `secret` it prints (it is shown once):

```js
await (await fetch("/api/v1/webhooks", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ url: "https://your-server.example.com/hook", events: ["task.approved"] }),
})).json();
```

Each event arrives as a `POST`:

```json
{ "eventId": "task.approved:...", "event": "task.approved", "at": "2026-12-11T09:00:00.000Z", "data": { "runId": "..." } }
```

Check the `x-signature` header before trusting it, and ignore an `eventId` you have already handled.

```js
import { createHmac, timingSafeEqual } from "node:crypto";

// rawBody is the request body exactly as received.
export function isGenuine(rawBody, signature, secret) {
  const expected = Buffer.from(`sha256=${createHmac("sha256", secret).update(rawBody).digest("hex")}`);
  const given = Buffer.from(signature ?? "");
  return given.length === expected.length && timingSafeEqual(given, expected);
}
```

The full description of every route is in [api.json](api.json).
