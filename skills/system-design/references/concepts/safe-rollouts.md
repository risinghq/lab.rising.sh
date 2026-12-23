---
title: Changes that cannot take everything down
family: load
summary: Send a change to a few servers first, keep the way back open, and learn from five outages that began with a change or a repair.
---

# Changes that cannot take everything down

In 2019, Cloudflare changed one rule of its firewall. The rule used all the CPU, and it reached every
machine within seconds. A large part of the web was down for about half an hour. The change was small. What
made it large was that it went everywhere at once.

## Change a few, then more

Send a new version to one server, then to one in a hundred, then to one region,
then to all. Compare the errors and the response times of the new servers with
the old ones at each step. A bad version then hurts a few people for a few
minutes.

Settings, firewall rules and the switches that turn a feature on need the same steps. They can
stop a service just as well as code can, and they often skip the checks.

## Keep the way back open

The previous version must be one command away, and that command must be used
often enough to be trusted.

A change of the database needs more care, because the old code must still be able to run. So do it in
steps:

1. Add the new column.
2. Let the new code write both columns.
3. Copy the old rows.
4. Read the new column.
5. Days later, remove the old one.

> **A good place to stop the first time.** Change a few, compare, then change more, and keep the way back
> open. The rest is about accidents and repairs.

## Limit what one command can do

A command that removes servers should refuse to go below what the service needs. After its outage in
2017, Amazon changed its tool in this way. It now removes capacity slowly, and stops at a minimum.

A command that deletes should show the name of the machine and the number of rows first.

## Know that the repair works

- Restore the newest backup on a schedule, every day if you can, and raise an alarm when it fails.
- Restart each system in full from time to time, and measure how long it takes.
- Keep a way in that does not need the thing you may have to repair. In 2021 Facebook cut the links between
  its data centers, and the tools for the repair needed those same links.

## What it costs

A slow rollout also makes a fix slow to reach everybody. Two versions must work
together for hours. A small service learns little from 1 percent of its few users.

## When everything comes back at once

A service returns after an hour. All clients try again, all caches are empty, and
the first minute has many times the normal load. It goes down again. Let people
in a part at a time, and let clients wait a random time before they retry.

## Five outages to learn from

Each company wrote a public report. In each one, somebody was changing or repairing something:

| Report | What happened | What made it large |
| --- | --- | --- |
| [GitLab, 2017](https://about.gitlab.com/blog/postmortem-of-database-outage-of-january-31/) | An engineer removed the data of the primary database by mistake | The daily backup had been failing, and nobody saw the warnings |
| [Amazon S3, 2017](https://aws.amazon.com/message/41926/) | A command with a wrong input removed too many servers | Two systems had to restart in full, which had not been done there for years |
| [GitHub, 2018](https://blog.github.com/news-insights/company-news/oct21-post-incident-analysis/) | Maintenance cut a link for 43 seconds, and the other coast took over the databases | Both sides had writes that the other lacked |
| [Cloudflare, 2019](https://blog.cloudflare.com/details-of-the-cloudflare-outage-on-july-2-2019/) | One rule used all the CPU | Rules went to every machine in seconds |
| [Facebook, 2021](https://engineering.fb.com/2021/10/05/networking-traffic/outage-details/) | A maintenance command cut the links between its data centres | The tools for the repair needed the same network |

## In the interview

The last question is often "how do you ship a change to this?". Name the steps
and the sign that stops them. "One server, then 1%, then one region. If errors
on the new servers are twice those on the old ones, it goes back by itself."
