# VDstudio space Shorts

GitHub Actions runs the editor and a stdio MCP server that provides reviewed source footage from its original publisher. Cloudflare Workers AI writes a five-scene English script and selects the shots. Aura-2 English narrates each scene, and FFmpeg creates the captions and mixes the existing longform `bg.mp3` under narration. Maton confirms the VDstudio channel ID before an upload. Source footage audio is discarded.

`preview` renders with the existing longform score and a reviewed example script without spending AI units or uploading. `dry-run` adds the Cloudflare script and voice. `publish` uploads once per Thai day. There is no Meta AI generation in this workflow. Schedule is 18:26 ICT and requires `SPACE_AUTO_PUBLISH=true`. The initial reviewed collection has four episodes, and the workflow errors when it runs out of topics.

The Worker uses the hosted Llama 3.3 and Aura-2 English models. Keep `SPACE_CF_FREE_CONFIRMED` unset until the Workers plan and its free-tier hard stop are verified, then deploy the dedicated Worker, configure a unique `SPACE_AI_KEY` secret on both GitHub and Cloudflare, and set the `SPACE_AI_URL` repo variable. Run `dry-run` before enabling the schedule. A 429 stops the run without switching to another plan or model.

The YouTube Data API can be used to look up references and publish finished Shorts. The MCP downloads source masters via permitted direct URLs. For any YouTube reference use a separately authorized source file supplied by the copyright holder. Keep the source and credit in the catalog. Check [YouTube's audiovisual policy](https://developers.google.com/youtube/terms/developer-policies) and [NASA's media guidelines](https://www.nasa.gov/nasa-brand-center/images-and-media/) when adding an entry.

The existing score is collected from the same access-controlled Cloudflare Worker route the `longform` workflow uses. The raw score is transient on the runner. The finished video adds the credit for AmbiNet's Pixabay tracks.
