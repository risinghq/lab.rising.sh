---
title: Changes that cannot take everything down
family: load
summary: Five companies wrote down how a change or a repair took their service down. Send a change to a few servers first, and keep the way back open.
---

# Changes that cannot take everything down

Five public reports tell how a large service went down. In each one, somebody
was changing or repairing something:

| Report | What happened | What made it large |
| --- | --- | --- |
| [GitLab, 2017](https://about.gitlab.com/blog/postmortem-of-database-outage-of-january-31/) | An engineer removed the data of the primary database by mistake | The daily dump had been failing, and nobody saw the warnings |
| [Amazon S3, 2017](https://aws.amazon.com/message/41926/) | A command with a wrong input removed too many servers | Two systems had to restart in full, which had not been done there for years |
| [GitHub, 2018](https://blog.github.com/news-insights/company-news/oct21-post-incident-analysis/) | Maintenance cut a link for 43 seconds, and the other coast took over the databases | Both sides had writes that the other lacked |
| [Cloudflare, 2019](https://blog.cloudflare.com/details-of-the-cloudflare-outage-on-july-2-2019/) | One rule used all the CPU | Rules went to every machine in seconds |
| [Facebook, 2021](https://engineering.fb.com/2021/10/05/networking-traffic/outage-details/) | A maintenance command took down the backbone | The tools for the repair needed the same network |

## Change a few, then more

Send a new version to one server, then to one in a hundred, then to one region,
then to all. Compare the errors and the response times of the new servers with
the old ones at each step. A bad version then hurts a few people for a few
minutes.

Configuration, firewall rules and feature flags need the same steps. They can
stop a service just as well as code can, and they often skip the checks.

## Keep the way back open

- The previous version must be one command away, and that command must be used
  often enough to be trusted.
- A change of the database comes in parts. Add the new column. Let the new code
  write both columns. Copy the old rows. Then read the new column, and remove the
  old one days later. Without
  this, the old code cannot run again.

## Limit what one command can do

A command that removes servers should refuse to go below what the service needs.
A command that deletes should show the name of the machine and the number of rows
first. Amazon's repair was of this kind. The tool now removes capacity slowly,
and stops at a minimum.

## Know that the repair works

- Restore the newest backup on a schedule, every day if you can, and raise an alarm when it fails.
- Restart each system in full from time to time, and measure how long it takes.
- Keep a way in that does not need the thing you may have to repair.

## What it costs

A slow rollout also makes a fix slow to reach everybody. Two versions must work
together for hours. A small service learns little from 1 percent of its few users.

## When everything comes back at once

A service returns after an hour. All clients try again, all caches are empty, and
the first minute has many times the normal load. It goes down again. Let people
in a part at a time, and let clients wait a random time before they retry.

## In the interview

The last question is often "how do you ship a change to this?". Name the steps
and the sign that stops them. "One server, then 1%, then one region. If errors
on the new servers are twice those on the old ones, it goes back by itself."
