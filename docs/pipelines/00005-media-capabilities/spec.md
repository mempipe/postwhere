# Spec 00005 — Media and channel limits

Images come first. Video has its own step, and keeps the intent open until it is built. The networks' documents were read on 2027-01-02.

## Decisions

### D1 — A file has an id and a path, and its bytes are stored under the id

Proposed: awaiting operator approval.

Binding: the pipeline that adds folders and a Media page, [#126](https://github.com/mempipe/postwhere/issues/126).

An uploaded file is an `asset`, and it belongs to one organization.

- **Its path** is the name people and agents see, such as `launch/editor.png`. It is unique among the organization's files. A part between slashes cannot be empty, `.` or `..`. A second `image.png` becomes `image (2).png`, because screenshots often share a name.
- **Its bytes** are at `v1/orgs/{organization_id}/assets/{asset_id}/data` in the object store. The path is not in the key, so renaming or moving a file never moves its bytes. Everything one organization stored has one prefix.

A later pipeline is in violation if it puts a path in an object key, or makes a post find its file by path.

Both rules are a subset of what Mempipe uses for its files. Left out: its encoded folder tree, its separate rows for folders, and its search indexes. They serve browsing and search, which #126 can add beside the path.

The record holds a type and a size for any file. Width and height are null for what has none. Today API accepts only JPEG, PNG, GIF and WebP, up to 16 MiB, which is Mastodon's default limit. It reads the type from the bytes, not from the name.

### D2 — Files go in and out through API, and the object store stays private

Proposed: awaiting operator approval.

Web and agents send a file to API, and API stores it. The object store has no public address, no browser access and no second set of permissions. API checks who may read a file as it does for every other record.

API holds one whole image in memory while it does this. That is fine at 16 MiB and not for video. The video step should send large files straight to the store.

`api migrate` makes the bucket. The settings are `S3_ENDPOINT`, `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY`, so another S3-compatible store can replace RustFS.

### D3 — Threads gets a link to one file that ends within two hours

Proposed: awaiting operator approval.

This answers the open question "How does Threads fetch private media without making the whole object store public?"

Worker gives Threads an address on API that names one file and the time it ends, signed with a key made from `CREDENTIALS_KEY`. Changing either breaks the signature. Nothing else can be read with it. It only ever leaves Postwhere in a request to Threads.

Threads has to reach that address. A copy at `localhost` or on a private network cannot send an image to Threads, and D5 says so before the post is made.

### D4 — A post keeps its own list of files

Proposed: awaiting operator approval.

Content, a publication and a reminder each hold an ordered list of files with a description of each. Making a publication copies the list, as it copies the text. Every channel of one post gets the same files. A publication can change its own list later.

- **Deleting a file** takes it out of the library. Whatever already uses it keeps it. Its bytes go only when nothing uses it.
- **Any member** may delete one, as any member may publish and cancel. An API key may not.
- **A post still needs text.** The intent asks for images with text.

### D5 — API decides what a channel accepts, and Web asks it

Proposed: awaiting operator approval.

One set of rules in API answers for the composer, for agents and for each request that could send something: creating, changing, sending again and approving. A refusal is 422 `channel_refuses`, names every problem in words, and changes nothing. Web asks the same rules while a person writes, and does not repeat them.

This answers the open question "Which limit values can each provider and Mastodon instance report reliably?"

| | Where the limits come from |
| --- | --- |
| Mastodon | Each instance reports its own at `/api/v2/instance`. API keeps the answer for ten minutes |
| Threads | It reports only the daily count. The rest is in its documents, so it is in API's code |
| LinkedIn | Its documents give no length for a post's text, so nothing is checked |

An instance that does not answer in five seconds stops nothing. The post is accepted, and the instance can still refuse it.

This answers the open question "How does each provider count text length, and can Pipewhere reproduce that count before publishing?"

- **Mastodon** counts what a reader sees as one character. A link counts as the number the instance reports, usually 23. A mention counts without its server.
- **Threads** counts each character as one, and an emoji as its UTF-8 bytes. It also refuses more than five different links.

Both can be reproduced closely. Neither publishes exactly what it takes for a link or an emoji. Where that is unclear, Postwhere takes the lower count. It then lets a text through that the network may refuse, and never stops one that the network would take.

### D6 — Files are sent in the steps before the commit

Proposed: awaiting operator approval.

This follows [Threads delivery D5](../00008-threads-delivery/spec.md): a step that posts nothing may run again. Each step sends one file, so each ends within the minute Restate allows. What a network answered is stored with the attempt, and the commit only names it.

- **Mastodon** takes an upload for each file, and the post names them. A repeated step can upload a file twice. The spare one belongs to no post.
- **Threads** makes a container for each image, and one for the post that holds them. One image needs only its own. An image may take up to five minutes to process before the attempt fails.

A file whose bytes are missing fails the attempt before anything is posted, per [infrastructure D4](../00001-infrastructure/spec.md).

### D7 — An agent adds images like a member does

Proposed: awaiting operator approval.

An API key may upload and list files, and name them in a publication. The publication waits for approval as before, and the person who approves it sees the images. The MCP server reads the image from the agent's own machine.

### D8 — LinkedIn takes text only for now

Proposed: awaiting operator approval.

The intent names Threads and Mastodon, and was written before [LinkedIn](../00030-linkedin/spec.md) was built. An image chosen for a LinkedIn channel is refused with the reason, and the person can send LinkedIn a post of its own. LinkedIn's own image upload can follow the same steps as Mastodon's.
