# VDstudio space Shorts

GitHub Actions runs the editor and a stdio MCP server that provides reviewed source footage from its original publisher. Cloudflare Workers AI writes a five-scene English script and selects the shots. Aura-2 English narrates each scene, and FFmpeg creates the captions and mixes the existing longform `bg.mp3` under narration. Maton confirms the VDstudio channel ID before an upload. Source footage audio is discarded.

`preview` tests editing and the existing longform score. `reviewed-preview` also renders the reviewed Saturn script with the English Kokoro voice on the GitHub runner. `reviewed-publish` needs `SPACE_REVIEWED_PUBLISH=true` and publishes that one reviewed clip. `dry-run` tests the Cloudflare script and voice. `publish` publishes a Cloudflare-narrated clip and enforces ten new space Shorts per Thai day. The ten primary runs start at 08:19 through 17:19 ICT, with three evening catch-up opportunities. Automatic publishing requires `SPACE_AUTO_PUBLISH=true`.

The Worker uses the hosted Clairic Flash and Aura-1 English models. Inference input is capped at 610 narration characters per clip. Ten full scripts use at most about 8,318 neurons for narration, before planning and other Workers using the same account. Keep `SPACE_CF_FREE_CONFIRMED` unset until the Workers plan and its free-tier hard stop are verified, then deploy the dedicated Worker, configure a unique `SPACE_AI_KEY` secret on both GitHub and Cloudflare, and set the `SPACE_AI_URL` repo variable. Run `dry-run` before enabling the schedule. A 429 stops the run.

The YouTube Data API can be used to look up references and publish finished Shorts. The MCP downloads source masters via permitted direct URLs. For any YouTube reference use a separately authorized source file supplied by the copyright holder. Keep the source and credit in the catalog. Check [YouTube's audiovisual policy](https://developers.google.com/youtube/terms/developer-policies) and [NASA's media guidelines](https://www.nasa.gov/nasa-brand-center/images-and-media/) when adding an entry.

The existing score is collected from the same access-controlled Cloudflare Worker route the `longform` workflow uses. The raw score is transient on the runner. The finished video adds the credit for AmbiNet's Pixabay tracks.

The reviewed source catalog contains ten distinct topics. Published topic IDs are checked against the channel's upload history. Add new reviewed source topics before the queue is used up.
