---
title: Resource APIs
family: interfaces
summary: How to write an interview API in minutes, with paths that name things, methods that fit, and clear inputs, outputs and status codes.
---

# Resource APIs

The API step takes about four minutes. The interviewer checks four things:
paths name resources, each method fits its job, each endpoint says what it
takes and where, and each says what it returns.

## Paths name things, not actions

A path names a resource. The method says what happens to it.

| Weak | Strong |
| --- | --- |
| `POST /createUrl` | `POST /urls` |
| `GET /getEvent?id=7` | `GET /events/7` |
| `POST /bookSeat` | `POST /bookings` |

Ids go in the path. Filters and paging go in the query:
`GET /places?lat=-12.05&lng=-77.04&radius=1000&category=cafe`.

## Methods fit the job

| Method | Use | Repeat it and |
| --- | --- | --- |
| `GET` | Read | nothing changes |
| `POST` | Create, or start an action | a second resource is made, unless it carries an idempotency key |
| `PUT` | Replace at a known path | nothing more changes |
| `PATCH` | Change some fields | depends on the change |
| `DELETE` | Remove | nothing more changes |

A payment or a booking is a `POST` with an `Idempotency-Key` header, so a
retried request does not charge twice. See
[charge a card once](idempotent-payments.md).

## Say where each input lives

- Path: which resource (`/documents/d1`).
- Query: filters, paging (`?cursor=…&limit=20`).
- Body: the new resource's fields.
- Header: the caller's identity and the idempotency key.

The caller's identity comes from the session or token, never from the body.
`POST /bookings {"userId": 42}` lets anyone book as user 42.

## Say what comes back

Name the body and the status code for success and for the errors that matter.

```http
POST /urls
Content-Type: application/json

{ "url": "https://example.com/long", "alias": "launch" }

201 Created
{ "code": "launch", "shortUrl": "https://sho.rt/launch" }

409 Conflict        alias already taken
400 Bad Request     url is not a valid URL
```

Other codes interviewers expect: `302` for a redirect, `404` for an unknown
id, `429` when a rate limit refuses, with a `Retry-After` header.

> **A good place to stop the first time.** Paths name things, the method fits, each input has its place,
> and each answer has a code. The next two parts are for special cases.

## Live connections

Some features need the server to speak first, such as a chat. Then add an open connection next to the
REST API: a WebSocket, where both sides speak, or server-sent events, where only the server does. Name it
like a resource (`GET /documents/d1/live?fromVersion=41`) and list the messages it carries.

## Admin endpoints

Settings that operators change, such as rate limit rules, get their own
resource: `PUT /admin/limits/free-plan {"perMinute": 100}`. Keep them behind a
separate role.

## In the interview

Name the resources first. Then give each endpoint its method, inputs, answer and
errors. "`POST /bookings` takes the seats and an idempotency key, and answers 201
with the booking, or 409 if a seat is gone. The user comes from the session, never
from the body."
