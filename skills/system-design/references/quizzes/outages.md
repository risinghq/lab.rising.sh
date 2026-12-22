---
topic:
  title: Famous outages
  summary: Five real bad days, told by the companies themselves. Decide what would have kept the day small.
  group: scale
  order: 6
concepts: [safe-rollouts, replication]
sources:
  - title: "GitLab: postmortem of the database outage of January 31, 2017"
    url: https://about.gitlab.com/blog/postmortem-of-database-outage-of-january-31/
  - title: "Amazon: summary of the S3 service disruption, 2017"
    url: https://aws.amazon.com/message/41926/
  - title: "GitHub: October 21 post-incident analysis, 2018"
    url: https://blog.github.com/news-insights/company-news/oct21-post-incident-analysis/
  - title: "Cloudflare: details of the outage on July 2, 2019"
    url: https://blog.cloudflare.com/details-of-the-cloudflare-outage-on-july-2-2019/
  - title: "Facebook: more details about the October 4 outage, 2021"
    url: https://engineering.fb.com/2021/10/05/networking-traffic/outage-details/
questions:
  - id: gitlab
    ask: >-
      GitLab, 2017. An engineer deletes the data of the live database by mistake. The S3 bucket
      for the daily dump turns out to be empty. The dump used the wrong version of the program
      and failed every time. What would have helped most?
    options:
      - text: A second replica of the database.
        why: >-
          It is good to have, and a healthy one could have taken over: files deleted on one server
          stay on the other. But theirs was empty that night, and a replica does repeat a wrong
          `DELETE`.
      - text: A job that restores the newest backup every day, and an alarm when it cannot.
        right: true
        why: >-
          The dump had been failing, and the mails about it were rejected. They were saved by a
          copy that an engineer had happened to make 6 hours before.
      - text: A rule that nobody may work on the live database.
        why: Somebody has to repair it. The question is what a mistake can cost.
  - id: s3
    ask: >-
      Amazon S3, 2017. Someone types a command to remove a few servers. One input is wrong, and
      it removes far more. Two central systems must restart in full. What did Amazon change?
    options:
      - text: The tool removes servers more slowly, and stops before a system has too few.
        right: true
        why: >-
          A person will mistype again. Now the tool refuses what the service could not survive.
      - text: Two people must type the command together.
        why: It slows down every repair. Two people can read the same wrong number.
      - text: Only senior engineers may use the tool.
        why: The report says that the person was allowed to use it and followed a known procedure.
  - id: github
    ask: >-
      GitHub, 2018. The link to the east coast breaks for 43 seconds. The west coast takes over
      the databases. Afterwards the service is degraded for 24 hours. Why so long?
    options:
      - text: The link was repaired too slowly.
        why: It was back after 43 seconds. Everything after that was about the data.
      - text: The west coast had too few servers.
        why: The distance made some things slow. The data was the reason for the long repair.
      - text: Each coast had writes that the other did not have, so they could not simply go back.
        right: true
        why: >-
          The change of the leader was quick, and nobody could undo it. They chose to restore
          from backups and lose nothing over being quick.
  - id: cloudflare
    ask: >-
      Cloudflare, 2019. A new firewall rule contains a pattern that uses all the CPU. Within
      seconds it is on every machine in the world. Their software is released in steps. Why not
      this rule?
    options:
      - text: Somebody skipped the steps to save time.
        why: The procedure allowed it. Rules went everywhere at once on purpose.
      - text: The tests for the rule failed, and nobody looked.
        why: The tests passed. They did not measure how much CPU the rule used.
      - text: Rules had to be quick against new attacks, so they had a path without steps.
        right: true
        why: >-
          The fast path was the dangerous one. Now a rule goes out in steps, and the path without
          steps is kept for an attack that is happening now.
  - id: facebook
    ask: >-
      Facebook, 2021. A command takes down the network between the data centers. The servers that
      answer for the name facebook.com then withdraw themselves. Why was the repair so slow?
    options:
      - text: The engineers did not know the cause.
        why: A command had just been run. The difficulty was to reach the machines.
      - text: The tools and the second way in were down as well, so people had to go there.
        right: true
        why: >-
          The buildings and the machines are hard to get into, as they should be. Facebook
          already practised losing a data center, and now plans to practise losing the network
          between them.
      - text: The data had to be restored from backups.
        why: The servers kept running. The hard part was to reach them.
---
