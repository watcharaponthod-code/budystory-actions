"""Scheduled VDstudio Shorts production, on GitHub-hosted runners."""
import datetime as dt
import json
import os
from pathlib import Path
import re
import subprocess
import sys
from urllib.error import HTTPError
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen
import uuid

ROOT = Path(__file__).resolve().parent
VIDEO_API = 'https://gateway.maton.ai/youtube/'
CHANNEL = 'UCovwtNBSLDVNAhOVuRduTew'
MUSIC = 'Music: Dreamy Soundscape for Meditation, Relaxing Ambient Soundscape, Weightless Soundscape for Sleep by AmbiNet (Pixabay Content License).'
THAI_ZONE = dt.timezone(dt.timedelta(hours=7))
DAILY_LIMIT = 10
TOPIC_MARKER = 'VDstudio Short: '
PREVIEW = {
    'title': "Why do Saturn's rings seem to vanish?",
    'scenes': [
        {'asset_id': 'cassini-crossing', 'caption': "Saturn's disappearing rings", 'voice': 'Saturn can appear to lose its rings. What changes is how we see them.'},
        {'asset_id': 'hubble-moons', 'caption': 'Look from the edge', 'voice': 'Think of a sheet of paper. From the front it is broad. From the edge it becomes a line.'},
        {'asset_id': 'cassini-crossing', 'caption': 'A changing angle', 'voice': 'Saturn and Earth travel around the Sun. As their positions change, the rings can turn nearly edge-on from our point of view.'},
        {'asset_id': 'hubble-moons', 'caption': 'Hubble visualization', 'voice': 'A small telescope can struggle to see them from that angle. In this visualization, several moons pass in front of Saturn.'},
        {'asset_id': 'cassini-crossing', 'caption': 'The rings are still there', 'voice': 'Cassini saw a similar effect when it crossed the ring plane. The rings stayed in place. The spacecraft simply saw them from a new angle.'},
    ],
}


def request(url, *, data=None, headers=None, limit=4_000_000, timeout=45):
    try:
        with urlopen(Request(url, data=data, headers=headers or {}), timeout=timeout) as response:
            body = response.read(limit + 1)
            if len(body) > limit:
                raise RuntimeError('Response exceeds size limit')
            return body
    except HTTPError as error:
        raise RuntimeError(f'{urlsplit(url).hostname} returned HTTP {error.code}') from None


class Media:
    def __init__(self, directory):
        self.process = subprocess.Popen([sys.executable, str(ROOT / 'media_mcp.py'), str(directory)],
                                        stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding='utf-8',
                                        env={'SYSTEMROOT': os.environ['SYSTEMROOT']} if 'SYSTEMROOT' in os.environ else {})
        self.number = 0

    def __enter__(self):
        self.call('initialize', {'protocolVersion': '2025-11-25', 'capabilities': {},
                                 'clientInfo': {'name': 'vdstudio-render', 'version': '1'}})
        self.process.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n')
        self.process.stdin.flush()
        return self

    def __exit__(self, *_exception):
        self.process.stdin.close()
        self.process.wait(timeout=10)

    def call(self, method, params):
        self.number += 1
        self.process.stdin.write(json.dumps({'jsonrpc': '2.0', 'id': self.number, 'method': method, 'params': params}) + '\n')
        self.process.stdin.flush()
        response = json.loads(self.process.stdout.readline())
        if response['id'] != self.number or response['result'].get('isError'):
            raise RuntimeError(f'MCP request failed: {method}, {params.get("name", "")}, {params.get("arguments", {})}')
        return response['result']

    def tool(self, name, arguments=None):
        result = self.call('tools/call', {'name': name, 'arguments': arguments or {}})
        return json.loads(result['content'][0]['text'])


def cloudflare(route, payload):
    url = os.environ['SPACE_AI_URL'].rstrip('/')
    parsed = urlsplit(url)
    if parsed.scheme != 'https' or not parsed.netloc.endswith('.workers.dev') or parsed.path:
        raise ValueError('Expected the dedicated HTTPS Cloudflare Worker URL')
    return request(url + route, data=json.dumps(payload).encode(), timeout=80,
                   headers={'Authorization': 'Bearer ' + os.environ['SPACE_AI_KEY'], 'Content-Type': 'application/json'})


def plan_episode(topic):
    visual_index = [{k: a[k] for k in ('id', 'description')} for a in topic['assets']]
    brief = {'question': topic['question'], 'facts': topic['facts'], 'available_assets': visual_index}
    plan = json.loads(cloudflare('/plan', brief))
    validate_plan(plan, topic)
    return plan


def validate_plan(plan, topic):
    allowed = {asset['id'] for asset in topic['assets']}
    if not isinstance(plan['title'], str) or not 8 <= len(plan['title']) <= 88:
        raise ValueError('Invalid short title')
    if len(plan['scenes']) != 5 or len({scene['asset_id'] for scene in plan['scenes']}) < 2:
        raise ValueError('The five-scene plan needs both footage sources')
    voices = []
    for scene in plan['scenes']:
        if scene['asset_id'] not in allowed or not 8 <= len(scene['caption']) <= 45:
            raise ValueError('The plan contains an unknown asset or a caption outside the screen budget')
        if not scene['voice'].isascii() or not 14 <= len(scene['voice'].split()) <= 29:
            raise ValueError('Narration must be English and fit its scene')
        voices.append(scene['voice'])
    if sum(len(voice) for voice in voices) > 610:
        raise ValueError('Narration exceeds the daily TTS budget')


def ffmpeg(*args, cwd):
    subprocess.run(['ffmpeg', '-v', 'error', '-y', *map(str, args)], check=True, cwd=cwd, timeout=145)


def probe(path):
    return json.loads(subprocess.check_output(['ffprobe', '-v', 'error', '-show_entries',
        'format=duration:stream=codec_type,width,height', '-of', 'json', str(path)], timeout=20))


def music_for(directory):
    url = os.environ['WORKER_URL'].rstrip('/')
    parsed = urlsplit(url)
    if parsed.scheme != 'https' or not parsed.netloc.endswith('.workers.dev'):
        raise ValueError('Music worker URL must be an existing workers.dev endpoint')
    path = directory / 'bg.mp3'
    # Use the same client and access path as the longform workflow.
    download = url + '/asset?' + urlencode({'k': 'bg.mp3', 'key': os.environ['CF_RUN_KEY']})
    result = subprocess.run(['curl', '-fsS', '--retry', '2', '--retry-all-errors', '--retry-delay', '3',
                             '--max-time', '40', '--max-filesize', '28000000', download, '-o', str(path)],
                            capture_output=True, timeout=130)
    if result.returncode:
        error = re.search(rb'error: (\d{3})', result.stderr)
        status = f'HTTP {error[1].decode()}' if error else f'curl exit {result.returncode}'
        raise RuntimeError(f'Could not retrieve the longform score ({status})')
    audio = probe(path)
    print(f"Longform score retrieved and validated ({float(audio['format']['duration']):.1f} seconds)", flush=True)
    return path


def caption(line):
    return ' '.join(re.sub(r'[{}\\\r\n]', ' ', line).split())


def subtitles(path, heading, text, duration):
    words = text.split()
    groups = [words[start:start + 6] for start in range(0, len(words), 6)]
    def timestamp(seconds):
        return f'0:{int(seconds // 60):02}:{seconds % 60:05.2f}'
    def event(start, end, style, line):
        return f'Dialogue: 0,{timestamp(start)},{timestamp(end)},{style},,0,0,0,,{caption(line)}\n'
    content = """[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
WrapStyle: 0
[V4+ Styles]
Format: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding
Style: Header,DejaVu Sans,62,&H00E1EFFF,&H00FFFFFF,&H00241910,&H00000000,-1,0,0,0,100,100,1,0,1,3,0,8,100,120,250,1
Style: Say,DejaVu Sans,52,&H00FFFFFF,&H00FFFFFF,&H00241910,&H00000000,-1,0,0,0,100,100,0,0,1,5,0,2,100,160,380,1
[Events]
Format: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text
"""
    content += event(0, duration, 'Header', heading)
    offset = 0.0
    for phrases in groups:
        end = offset + duration * len(phrases) / len(words)
        content += event(offset, end, 'Say', ' '.join(phrases))
        offset = end
    path.write_text(content, encoding='utf-8')


def assemble(directory, plan, assets, music, mode):
    durations = []
    reviewed = mode.startswith('reviewed-')
    extension = 'wav' if reviewed else 'mp3'
    if reviewed:
        import soundfile
        from kokoro_onnx import Kokoro
        model = Path(os.environ['SPACE_VOICE_DIR'])
        narrator = Kokoro(str(model / 'voice.onnx'), str(model / 'voices.bin'))
    for index, scene in enumerate(plan['scenes']):
        voice = directory / f'voice{index}.{extension}'
        if mode == 'preview':
            ffmpeg('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', 11, voice, cwd=directory)
        elif reviewed:
            samples, sample_rate = narrator.create(scene['voice'], voice='af_heart', speed=0.94, lang='en-us')
            if not samples.size or abs(samples).max() < 0.02:
                raise RuntimeError('The reviewed narration is silent')
            soundfile.write(voice, samples, sample_rate, subtype='PCM_16')
        else:
            voice.write_bytes(cloudflare('/voice', {'text': scene['voice']}))
        durations.append(float(probe(voice)['format']['duration']))
    spoken_length = sum(durations)
    target_length = max(50, min(56, spoken_length))
    speed = spoken_length / target_length
    if not 0.76 <= speed <= 1.24 or min(durations) < 3:
        raise RuntimeError('Narration does not fit a one-minute Short at a natural speed')
    print(f'Narration duration: {spoken_length:.2f}s before tempo adjustment ({mode})', flush=True)
    offsets = {key: 0 for key in assets}
    for index, (seconds, scene) in enumerate(zip(durations, plan['scenes'])):
        length = seconds / speed
        subtitles(directory / f'scene{index}.ass', scene['caption'], scene['voice'], length)
        asset_id = scene['asset_id']
        source = assets[asset_id]['path']
        start = min(offsets[asset_id], max(0.0, float(probe(source)['format']['duration']) - length - 0.1))
        offsets[asset_id] += length
        filters = ("scale=1000:1000:force_original_aspect_ratio=decrease:force_divisible_by=2,"
                   "pad=1080:1920:(ow-iw)/2:(oh-ih)/2:color=0x101924,setsar=1,"
                   f"fps=30,ass=scene{index}.ass")
        ffmpeg('-stream_loop', -1, '-ss', f'{start:.2f}', '-i', source, '-i', f'voice{index}.{extension}',
               '-map', '0:v:0', '-map', '1:a:0', '-vf', filters, '-af', f'atempo={speed:.5f},apad',
               '-t', f'{length:.3f}', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', 22, '-pix_fmt', 'yuv420p',
               '-c:a', 'aac', '-ar', 48000, '-ac', 2, f'part{index}.mp4', cwd=directory)
    with (directory / 'parts.txt').open('w', encoding='utf-8') as stream:
        stream.writelines(f"file 'part{i}.mp4'\n" for i in range(len(durations)))
    final = directory / 'final.mp4'
    ffmpeg('-f', 'concat', '-safe', 1, '-i', 'parts.txt', '-stream_loop', -1, '-i', music,
           '-filter_complex', f'[0:a]volume=1.0[v];[1:a]volume=-22dB,afade=t=in:d=0.6,afade=t=out:st={target_length - 2:.2f}:d=2[m];'
                              '[v][m]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95[a]',
           '-map', '0:v:0', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k',
           '-movflags', '+faststart', final, cwd=directory)
    info = probe(final)
    width_height = [(s['width'], s['height']) for s in info['streams'] if s['codec_type'] == 'video']
    length = float(info['format']['duration'])
    if width_height != [(1080, 1920)] or not 49.8 <= length <= 59 or not any(s['codec_type'] == 'audio' for s in info['streams']):
        raise RuntimeError('Final video failed media verification')
    print(f'Render verified: 1080x1920, {length:.2f}s, {final.stat().st_size:,} bytes with audio', flush=True)
    return final


def youtube(route, query, data=None, content_type=None):
    headers = {'Authorization': 'Bearer ' + os.environ['MATON_API_KEY'],
               'Maton-Connection': os.environ['MATON_VD_CONNECTION']}
    if content_type:
        headers['Content-Type'] = content_type
    return json.loads(request(VIDEO_API + route + '?' + urlencode(query), data=data, headers=headers, timeout=180))


def verified_uploads_playlist():
    result = youtube('youtube/v3/channels', {'part': 'contentDetails', 'mine': 'true'})
    if [item['id'] for item in result['items']] != [CHANNEL]:
        raise RuntimeError('Maton connection did not resolve to VDstudio')
    return result['items'][0]['contentDetails']['relatedPlaylists']['uploads']


def upload(final, topic, title):
    credits = '\n'.join(f"{asset['credit']} — {asset['source']}" for asset in topic['assets'])
    description = '\n'.join([title, '', 'Sources and footage credits', *topic['sources'], credits, MUSIC,
                             '', '#shorts #space #astronomy', TOPIC_MARKER + topic['id']])
    metadata = {'snippet': {'title': title, 'description': description, 'defaultLanguage': 'en',
                            'defaultAudioLanguage': 'en', 'categoryId': '28'},
                'status': {'privacyStatus': 'public', 'selfDeclaredMadeForKids': False}}
    boundary = uuid.uuid4().hex
    message = (f'--{boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{json.dumps(metadata)}\r\n'
               f'--{boundary}\r\nContent-Type: video/mp4\r\n\r\n').encode()
    result = youtube('upload/youtube/v3/videos', {'part': 'snippet,status', 'uploadType': 'multipart'},
                     message + final.read_bytes() + f'\r\n--{boundary}--\r\n'.encode(),
                     'multipart/related; boundary=' + boundary)
    if result.get('snippet', {}).get('channelId') != CHANNEL or not re.fullmatch(r'[\w-]{11}', result.get('id', '')):
        raise RuntimeError('Upload result did not verify VDstudio and video ID')
    print('Uploaded https://youtube.com/shorts/' + result['id'], flush=True)


def published_shorts(playlist, today):
    used, today_count = set(), 0
    token = None
    while True:
        query = {'part': 'snippet,contentDetails', 'playlistId': playlist, 'maxResults': 50}
        if token:
            query['pageToken'] = token
        page = youtube('youtube/v3/playlistItems', query)
        for record in page['items']:
            lines = record['snippet'].get('description', '').splitlines()
            if not lines or not lines[-1].startswith(TOPIC_MARKER):
                continue
            used.add(lines[-1].removeprefix(TOPIC_MARKER).strip())
            published = record['contentDetails'].get('videoPublishedAt')
            if published and dt.datetime.fromisoformat(published).astimezone(THAI_ZONE).date() == today:
                today_count += 1
        token = page.get('nextPageToken')
        if not token:
            return used, today_count


def main():
    if os.environ.get('GITHUB_ACTIONS') != 'true':
        raise SystemExit('Production renders run on GitHub Actions')
    mode = os.environ['SPACE_MODE']
    if mode not in ('preview', 'reviewed-preview', 'reviewed-publish', 'dry-run', 'publish'):
        raise SystemExit('Unsupported workflow mode')
    publish = mode in ('publish', 'reviewed-publish')
    playlist = verified_uploads_playlist()
    print('Maton authorization resolves to VDstudio', flush=True)
    directory = Path('space-shorts-output').resolve()
    directory.mkdir(exist_ok=True)
    with Media(directory) as media:
        topics = media.tool('search_footage')
        used, today_count = published_shorts(playlist, dt.datetime.now(THAI_ZONE).date()) if publish or mode == 'dry-run' else (set(), 0)
        if publish and today_count >= DAILY_LIMIT:
            print(f'Daily limit reached: {today_count} VDstudio space Shorts')
            return
        if mode == 'preview' or mode.startswith('reviewed-'):
            topic, plan = next(item for item in topics if item['id'] == 'saturn-rings-edge-on'), PREVIEW
            if publish and topic['id'] in used:
                print('The reviewed Saturn Short has already been published')
                return
        else:
            topic = next((item for item in topics if item['id'] not in used), None)
            if topic is None:
                raise RuntimeError('All reviewed astronomy topics were published')
            plan = plan_episode(topic)
        print(f"Topic: {topic['id']}", flush=True)
        assets = {}
        for key in dict.fromkeys(scene['asset_id'] for scene in plan['scenes']):
            assets[key] = media.tool('download_footage', {'asset_id': key})
            print(f'Downloaded reviewed footage {key} through MCP', flush=True)
        final = assemble(directory, plan, assets, music_for(directory), mode)
        if publish:
            upload(final, topic, plan['title'])


if __name__ == '__main__':
    main()
