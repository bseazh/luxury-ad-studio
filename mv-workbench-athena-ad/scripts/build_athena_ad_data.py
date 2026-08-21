import json
from pathlib import Path

out = Path(__file__).resolve().parents[1] / 'ad-data' / 'athena_90s_ad_project.json'

STYLE = (
    'cinematic realism, low saturation warm tone, old money luxury aesthetic, '
    '35mm film grain, shallow depth of field, Rembrandt lighting, editorial fashion photography, '
    'muted earth tones, premium jewelry commercial, high texture, 8k'
)
NEG = (
    'ugly, deformed, noisy, blurry, low quality, overexposed, oversaturated, neon colors, '
    'cartoon, anime, 3d render, watermark, text, logo, signature, subtitles, captions, UI, '
    'extra fingers, malformed hands, bad anatomy, jpeg artifacts, duplicated necklace, fake coin details'
)
SILENT = (
    'Silent video only: do not generate BGM, background music, soundtrack, singing, voiceover, sound effects, '
    'ambient sound, captions, subtitles, text, UI, logos, watermarks, arrows, panel borders, or storyboard notes.'
)
PRODUCT_LOCK = (
    'Product identity lock: one gold ancient Athena coin pendant necklace, helmeted Athena relief on the coin face, '
    'fine carved gold texture, olive branch and owl symbolism where visible, subtle laser-etched holographic rainbow reflection, '
    'K-gold chain, premium old-money jewelry feeling. Keep the coin circular, elegant, and consistent across shots.'
)

assets = [
    {"id": "coin_front", "label": "古币正面浮雕", "path": "ad-assets/athena/IMG_6145.JPEG", "use": "Athena relief macro / product lock"},
    {"id": "laser_side", "label": "镭射光纹", "path": "ad-assets/athena/IMG_6152.JPEG", "use": "holographic laser reflection reference"},
    {"id": "wearing_collarbone", "label": "锁骨佩戴", "path": "ad-assets/athena/IMG_6165.JPEG", "use": "wearing position and scale"},
    {"id": "forging_texture", "label": "锻造质感", "path": "ad-assets/athena/IMG_6166.JPEG", "use": "gold texture and dramatic light"},
    {"id": "coin_angle", "label": "古币角度", "path": "ad-assets/athena/IMG_6149.JPEG", "use": "alternate relief angle"},
    {"id": "coin_detail", "label": "古币细节", "path": "ad-assets/athena/IMG_6151.JPEG", "use": "extra product detail"},
]

environments = [
    {
        "id": "env_dark_studio", "name": "暗室 · 琥珀单点光", "aspect": "16:9",
        "prompt": f"Dark minimalist studio space, single amber point light slowly revealing an ancient gold Athena coin pendant on dark velvet, surrounding area in deep shadow, only the helmeted Athena relief visible, laser-etched holographic rainbow light catching on the coin surface, dust particles in the light beam, dramatic chiaroscuro, warm amber 2800K spotlight, deep black negative space, {STYLE}. {PRODUCT_LOCK}",
        "negative_prompt": NEG
    },
    {
        "id": "env_athenian_workshop", "name": "公元前5世纪雅典铸币工坊", "aspect": "16:9",
        "prompt": f"Interior of a 5th century BC Athenian goldsmith workshop, stone chamber with low arched ceiling, central forge with glowing coals and gold crucible, hammer and anvil for striking coin reliefs, gold leaf sheets on a worn wooden table, terracotta oil lamps on stone walls, warm firelight 2800K casting dramatic shadows, gold dust particles in light beams, low saturation warm bronze tone, cinematic wide shot, 24mm lens, {STYLE}",
        "negative_prompt": NEG
    },
    {
        "id": "env_parthenon", "name": "雅典卫城神庙内殿", "aspect": "16:9",
        "prompt": f"Interior of the Parthenon naos, towering marble columns, a distant statue of Athena in gold and ivory impression, rows of oil lamps casting warm light, marble floor reflections, olive wood altar, dust particles in bronze light beams, sacred calm atmosphere, low saturation warm tone, cinematic wide angle, {STYLE}",
        "negative_prompt": NEG
    },
    {
        "id": "env_luxury_office", "name": "高级办公室 · 晨光", "aspect": "16:9",
        "prompt": f"Modern luxury corner office, floor-to-ceiling windows with soft morning city skyline, warm natural window light streaming in, mahogany desk with contract documents and fountain pen, leather chair, minimal art on walls, muted ivory and walnut palette, old money aesthetic, quiet confidence, cinematic realism, {STYLE}",
        "negative_prompt": NEG
    },
    {
        "id": "env_black_podium", "name": "终幕 · 纯黑展台", "aspect": "16:9",
        "prompt": f"Pure black background, dark velvet pedestal, single gold ancient Athena coin pendant displayed with the chain coiled elegantly beside the coin, warm amber spotlight from above, laser-etched holographic rainbow light flowing across the relief surface, extreme minimal luxury product hero scene, no text, no logo, {STYLE}. {PRODUCT_LOCK}",
        "negative_prompt": NEG
    },
]

characters = [
    {
        "id": "char_modern_wearer", "name": "现代佩戴者", "role": "唯一现代女性主角",
        "prompt": f"A 30-year-old East Asian woman, intelligent composed face with defined jawline, warm determined eyes, sleek black hair in a low chignon, minimal elegant makeup, wearing a tailored ivory silk blouse, wearing a gold ancient Athena coin pendant necklace resting at the collarbone, the pendant has laser-etched Athena relief with subtle rainbow reflection, standing in warm morning window light, calm confident gaze, editorial luxury portrait, 85mm lens, {STYLE}. {PRODUCT_LOCK}",
        "negative_prompt": NEG
    },
    {
        "id": "char_modern_hands", "name": "现代佩戴者 · 手部锁骨", "role": "扣项链与锁骨特写",
        "prompt": f"Extreme close-up of elegant East Asian woman's hands fastening a gold ancient Athena coin pendant necklace around her neck, slender fingers with nude nail polish, silk blouse collar, gold chain catching morning light, coin relief detail visible with subtle laser-etched rainbow reflection, soft window light, shallow depth of field, luxury jewelry photography, {STYLE}. {PRODUCT_LOCK}",
        "negative_prompt": NEG
    },
    {
        "id": "char_priestess", "name": "古希腊女祭司", "role": "千年流转佩戴者",
        "prompt": f"Close-up of ancient Greek priestess's hand holding a gold Athena coin pendant to her neck, white peplos fabric, olive leaf golden diadem partially visible, marble interior, oil lamp light, warm bronze 2800K, graceful sacred gesture, 85mm lens, {STYLE}. {PRODUCT_LOCK}",
        "negative_prompt": NEG
    },
    {
        "id": "char_goldsmith", "name": "雅典金匠双手", "role": "铸币者",
        "prompt": f"Close-up of ancient Greek goldsmith's worn calloused hands hammering an Athena coin relief into a gold coin blank on an anvil, sparks and gold dust flying, warm forge firelight 2800K, hammer frozen at the moment of impact, metal texture extremely detailed, 85mm lens, {STYLE}. {PRODUCT_LOCK}",
        "negative_prompt": NEG
    },
    {
        "id": "char_roman", "name": "罗马元老院女性", "role": "掌权者",
        "prompt": f"Close-up of a Roman senator woman's hand wearing an ancient Athena coin pendant on a gold chain, white marble background, toga fabric, golden bronze 3000K light, poised authoritative gesture, refined old-world power, 85mm lens, {STYLE}. {PRODUCT_LOCK}",
        "negative_prompt": NEG
    },
    {
        "id": "char_renaissance", "name": "文艺复兴女画家", "role": "创造者",
        "prompt": f"Close-up of a Renaissance woman painter's neck with a gold Athena coin pendant, dark red velvet dress collar, oil paint on fingers near the collarbone, candlelight 3200K, painterly shadows, tactile velvet and gold contrast, 85mm lens, {STYLE}. {PRODUCT_LOCK}",
        "negative_prompt": NEG
    },
    {
        "id": "char_victorian", "name": "维多利亚珠宝匣", "role": "坚守者意象",
        "prompt": f"Close-up of a Victorian lady's dark velvet jewelry box with a gold Athena coin pendant among pearls, aged gold patina, gas lamp light 3400K, antique luxury, tactile velvet interior, 100mm macro lens, {STYLE}. {PRODUCT_LOCK}",
        "negative_prompt": NEG
    },
    {
        "id": "char_wwii_medic", "name": "二战女军医", "role": "逆行者",
        "prompt": f"Close-up of a WWII female army medic's olive drab uniform pocket with a gold Athena coin pendant tucked inside, dog tags nearby, warm field lamp light 3200K, quiet bravery, worn fabric texture, 85mm lens, {STYLE}. {PRODUCT_LOCK}",
        "negative_prompt": NEG
    },
    {
        "id": "char_2000s_programmer", "name": "千禧年女程序员", "role": "答案寻找者",
        "prompt": f"Close-up of a 2000s woman programmer's collarbone with a gold Athena coin pendant, CRT monitor blue glow mixed with warm desk lamp light, keyboard bokeh in the foreground, focused late-night atmosphere, 85mm lens, {STYLE}. {PRODUCT_LOCK}",
        "negative_prompt": NEG
    },
]

# 18 shots, fixed 5 seconds each for a simple 90s batch pipeline.
shots = [
    ("S01", "序幕：暗室初现", "00:00-00:05", "ECU", "fixed overhead", "—", "A single amber point light slowly reveals the ancient gold Athena coin on dark velvet; the helmeted relief emerges from darkness and a laser rainbow glides across the coin face.", "env_dark_studio", ["coin_front", "laser_side"], "Create a 4-panel black and white cinematic storyboard for an extreme close-up product reveal: panel 1 pure darkness with a tiny amber glint, panel 2 the circular coin edge appears on dark velvet, panel 3 helmeted Athena relief comes out of shadow, panel 4 holographic rainbow reflection travels across the gold surface. No words, no labels, no arrows, no UI."),
    ("S02", "序幕：雅典娜凝视", "00:05-00:10", "ECU", "slow push-in", "我已存在两千三百年", "Slowly push into the eye and helmet detail of Athena on the coin relief, as if the goddess is watching the viewer through gold and shadow.", "env_dark_studio", ["coin_front", "laser_side"], "Create a 4-panel black and white cinematic storyboard for a slow macro push into the Athena relief: panel 1 coin face in shadow, panel 2 helmet crest sharpens, panel 3 the goddess eye fills the frame, panel 4 a thin holographic light crosses the eye detail. No text or annotations."),
    ("A01", "诞生：雅典工坊全景", "00:10-00:15", "WS", "slow push, low angle", "我在雅典铸币厂诞生", "A 5th century BC Athenian goldsmith workshop, forge glowing, a craftsman strikes a gold coin blank while sparks and dust float in firelight.", "env_athenian_workshop", ["forging_texture"], "Create a 4-panel black and white cinematic storyboard inside an ancient Athenian goldsmith workshop: panel 1 wide stone chamber and forge, panel 2 goldsmith raises hammer, panel 3 impact throws sparks, panel 4 gold dust floats toward the coin blank. No text, no arrows."),
    ("A02", "诞生：锤入浮雕", "00:15-00:20", "ECU", "locked oblique close-up", "—", "Extreme close-up of calloused hands hammering the Athena relief into a gold blank; sparks, metal texture and firelight dominate the frame.", "env_athenian_workshop", ["forging_texture", "coin_front"], "Create a 4-panel black and white macro storyboard of the forging moment: panel 1 hammer above coin blank, panel 2 fingers steady the metal, panel 3 hammer impact compresses the relief, panel 4 a fresh Athena face catches firelight. No written labels or symbols."),
    ("A03", "第一位佩戴者", "00:20-00:25", "CU", "gentle side close-up", "第一位把我戴上的人", "An ancient Greek priestess lifts the Athena coin pendant to her neck, white peplos fabric and marble interior glowing in oil lamp light.", "env_parthenon", ["coin_front"], "Create a 4-panel black and white storyboard of an ancient Greek priestess receiving the pendant: panel 1 marble interior and oil lamps, panel 2 her hand lifts the coin, panel 3 coin touches the neck, panel 4 her calm sacred posture settles. No text or arrows."),
    ("A04", "流转：罗马掌权者", "00:25-00:30", "CU", "fast elegant cut", "我守护过掌权者", "Roman senator woman's hand wears the Athena coin on a gold chain against white marble, authority expressed through a controlled hand gesture.", "env_parthenon", ["coin_front"], "Create a 4-panel black and white storyboard for a Roman-era quick cut: panel 1 marble corridor, panel 2 woman's hand draws the chain forward, panel 3 coin rests near toga fabric, panel 4 confident hand closes over the pendant. No text or annotations."),
    ("A05", "流转：文艺复兴创造者", "00:30-00:35", "CU", "match cut from gold to paint", "我守护过创造者", "A Renaissance woman painter's neck and paint-stained fingers, the Athena pendant resting against dark red velvet under candlelight.", "env_parthenon", ["coin_front"], "Create a 4-panel black and white storyboard for a Renaissance painter quick cut: panel 1 candle and velvet collar, panel 2 paint-stained fingers approach pendant, panel 3 coin shines against red velvet, panel 4 brush hand moves out of frame into darkness. No text."),
    ("A06", "流转：维多利亚坚守者", "00:35-00:40", "ECU", "macro still life", "我守护过坚守者", "A Victorian dark velvet jewelry box opens to reveal the Athena coin among pearls, gas lamp light grazing aged gold.", "env_dark_studio", ["coin_front"], "Create a 4-panel black and white macro storyboard for a Victorian jewelry box: panel 1 box lid opening, panel 2 pearls slide slightly, panel 3 coin face appears among pearls, panel 4 gas lamp highlight moves across the relief. No text or arrows."),
    ("A07", "流转：二战逆行者", "00:40-00:45", "CU", "handheld intimate close-up", "我守护过逆行者", "A WWII female medic keeps the Athena coin tucked inside an olive drab uniform pocket near dog tags, warm field lamp light and worn fabric texture.", "env_dark_studio", ["coin_front"], "Create a 4-panel black and white storyboard for a WWII medic memory: panel 1 olive uniform pocket, panel 2 dog tags swing, panel 3 fingers tuck the coin inside, panel 4 the pocket presses close to the heart. No text or symbols."),
    ("A08", "流转：千禧答案者", "00:45-00:50", "CU", "CRT glow match cut", "我守护过每一个时代需要答案的人", "A 2000s woman programmer wearing the Athena pendant, CRT blue glow mixes with warm desk lamp light while code reflections flicker softly.", "env_luxury_office", ["coin_front", "laser_side"], "Create a 4-panel black and white storyboard for a 2000s programmer quick cut: panel 1 CRT glow on desk, panel 2 keyboard hands pause, panel 3 pendant catches mixed blue and warm light, panel 4 her silhouette leans toward the answer. No readable screen text."),
    ("A09", "视觉高潮：镭射环绕", "00:50-00:55", "ECU", "15cm macro orbit", "每一次流转，都有人为我重新锻造", "Extreme macro orbit around the ancient gold Athena coin, the helmet, olive branch and owl details shifting as holographic rainbow light flows across the carved surface.", "env_dark_studio", ["coin_front", "laser_side", "forging_texture"], "Create a 4-panel black and white storyboard for the product visual climax: panel 1 coin at three-quarter macro angle, panel 2 orbit reveals helmet relief, panel 3 light streak crosses olive branch and owl detail, panel 4 coin appears newly forged in a rainbow-like highlight. No text, no arrows."),
    ("B01", "现代：扣上项链", "00:55-01:00", "CU", "slow push behind neck", "而你，恰好是现在", "Modern East Asian woman fastens the gold Athena coin pendant behind her neck; silk blouse collar and morning light define the intimate gesture.", "env_luxury_office", ["wearing_collarbone", "laser_side"], "Create a 4-panel black and white storyboard in a modern luxury office: panel 1 woman's hands lift the chain, panel 2 clasp behind neck, panel 3 hair and silk collar catch morning light, panel 4 pendant begins to drop toward collarbone. No text or annotations."),
    ("B02", "现代：落在锁骨", "01:00-01:05", "ECU", "locked macro", "—", "The pendant settles on her collarbone; a laser-etched rainbow reflection flows across the Athena relief as morning light hits the gold.", "env_luxury_office", ["wearing_collarbone", "laser_side"], "Create a 4-panel black and white macro storyboard: panel 1 chain descends, panel 2 coin touches skin, panel 3 relief catches a sharp light line, panel 4 subtle rainbow-like shimmer spreads across the pendant. No text, no arrows."),
    ("B03", "现代：窗前出现", "01:05-01:10", "MS", "slow frontal push", "所以我来了", "She stands by the office window in ivory silk, city skyline behind her, the Athena pendant catching warm morning light with quiet confidence.", "env_luxury_office", ["wearing_collarbone"], "Create a 4-panel black and white storyboard: panel 1 luxury office window silhouette, panel 2 medium shot of woman turning slightly, panel 3 pendant catches light at collarbone, panel 4 her confident gaze aligns with the city skyline. No text."),
    ("B04", "现代：签下合同", "01:10-01:15", "CU", "hand-following glide", "—", "Her hand signs a contract with a fountain pen on mahogany; the pendant swings near the desk edge and flashes with a laser reflection.", "env_luxury_office", ["wearing_collarbone", "laser_side"], "Create a 4-panel black and white storyboard for the contract gesture: panel 1 mahogany desk and pen, panel 2 hand begins signature, panel 3 pendant swings near wrist, panel 4 signature finishes as the gold coin flashes. No readable document text."),
    ("B05", "现代：锁骨微距环绕", "01:15-01:20", "ECU", "8cm collarbone orbit", "—", "Extreme close orbit around the Athena coin pendant resting on her collarbone; skin texture, gold chain and holographic relief shift with each angle.", "env_luxury_office", ["wearing_collarbone", "laser_side"], "Create a 4-panel black and white macro storyboard for an intimate collarbone orbit: panel 1 pendant on skin, panel 2 orbit reveals chain curve, panel 3 relief glows with shifting light, panel 4 coin and collarbone settle in a luxury stillness. No text or annotations."),
    ("B06", "现代：回眸微笑", "01:20-01:25", "CU", "fixed frontal close-up", "—", "She turns back with a subtle clear smile, warm determined eyes, the Athena pendant at her collarbone reflecting morning light.", "env_luxury_office", ["wearing_collarbone"], "Create a 4-panel black and white storyboard: panel 1 shoulder starts to turn, panel 2 hair moves in morning backlight, panel 3 her eyes meet camera, panel 4 subtle smile with pendant glowing at collarbone. No text."),
    ("F01", "终幕：智慧找到你", "01:25-01:30", "ECU to product hero", "slow pullback", "不是我选择了你，是智慧，找到了值得守护的人", "Return to the coin on dark velvet, holographic light makes one final pass across the relief, then the camera pulls back into a minimal black hero frame with space reserved for a later brand overlay.", "env_black_podium", ["coin_front", "laser_side"], "Create a 4-panel black and white closing storyboard: panel 1 coin face in dark velvet macro, panel 2 final light passes across Athena, panel 3 camera pulls back to black luxury negative space, panel 4 clean product hero frame with empty space for later typography overlay. No generated text, no logo, no labels."),
]

video_prompt_template = (
    "Use the storyboard reference as the visual source for this 5-second silent jewelry commercial shot. "
    "Follow the shot description, camera movement and emotional progression exactly, but do not reproduce storyboard borders, notes, arrows or panel layout in the final video. "
    f"{SILENT}\n\n"
    "Shot: {id} — {title}. Time window {timecode}. Shot size {shot_size}. Camera: {camera}. Voiceover timing reference only, not audio generation: {voiceover}. "
    "Visual action: {visual}\n\n"
    f"{PRODUCT_LOCK} Maintain cinematic realism, low saturation warm tone, old-money luxury, 35mm film grain, premium jewelry macro texture, controlled warm light and shallow depth of field. "
    "The final frame of this shot should hold for a subtle 0.5 second visual pause so it can cut cleanly into the next shot."
)
for s in shots:
    shot = {
        "id": s[0], "title": s[1], "timecode": s[2], "duration": 5,
        "shot_size": s[3], "camera": s[4], "voiceover": s[5], "visual": s[6],
        "environment_id": s[7], "reference_asset_ids": s[8],
        "storyboard_prompt": f"{STYLE}\n\n{s[9]}\n\nProduct continuity: {PRODUCT_LOCK}\nAspect ratio 16:9. The storyboard should be clean and useful for image-to-video reference, with strong readable composition, cinematic lighting, no text, no subtitles, no arrows, no frame labels, no UI.",
        "storyboard_negative_prompt": NEG,
        "video_prompt": video_prompt_template.format(id=s[0], title=s[1], timecode=s[2], shot_size=s[3], camera=s[4], voiceover=s[5], visual=s[6]),
        "video_negative_prompt": NEG + ', audio, music, soundtrack, voice, sound effects'
    }
    # Assign character references by era/modern stage
    if shot["id"] in ["B01", "B02", "B03", "B04", "B05", "B06"]:
        shot["character_ids"] = ["char_modern_wearer", "char_modern_hands"]
    elif shot["id"] == "A02":
        shot["character_ids"] = ["char_goldsmith"]
    elif shot["id"] == "A03":
        shot["character_ids"] = ["char_priestess"]
    elif shot["id"] == "A04":
        shot["character_ids"] = ["char_roman"]
    elif shot["id"] == "A05":
        shot["character_ids"] = ["char_renaissance"]
    elif shot["id"] == "A06":
        shot["character_ids"] = ["char_victorian"]
    elif shot["id"] == "A07":
        shot["character_ids"] = ["char_wwii_medic"]
    elif shot["id"] == "A08":
        shot["character_ids"] = ["char_2000s_programmer"]
    else:
        shot["character_ids"] = ["char_modern_wearer"]
    shot.setdefault("notes", "")
    sdict = shot
    # replace tuple slot by object in a separate list

shot_objects = []
# reconstruct from updated local variable impossible from loop? rebuild from comprehension-like loop above by appending
shot_objects = []
for s in shots:
    shot = {
        "id": s[0], "title": s[1], "timecode": s[2], "duration": 5,
        "shot_size": s[3], "camera": s[4], "voiceover": s[5], "visual": s[6],
        "environment_id": s[7], "reference_asset_ids": s[8],
        "storyboard_prompt": f"{STYLE}\n\n{s[9]}\n\nProduct continuity: {PRODUCT_LOCK}\nAspect ratio 16:9. The storyboard should be clean and useful for image-to-video reference, with strong readable composition, cinematic lighting, no text, no subtitles, no arrows, no frame labels, no UI.",
        "storyboard_negative_prompt": NEG,
        "video_prompt": video_prompt_template.format(id=s[0], title=s[1], timecode=s[2], shot_size=s[3], camera=s[4], voiceover=s[5], visual=s[6]),
        "video_negative_prompt": NEG + ', audio, music, soundtrack, voice, sound effects',
        "notes": "18×5秒结构，便于批量提交视频 API；成片总时长90秒。"
    }
    if shot["id"] in ["B01", "B02", "B03", "B04", "B05", "B06"]:
        shot["character_ids"] = ["char_modern_wearer", "char_modern_hands"]
    elif shot["id"] == "A02":
        shot["character_ids"] = ["char_goldsmith"]
    elif shot["id"] == "A03":
        shot["character_ids"] = ["char_priestess"]
    elif shot["id"] == "A04":
        shot["character_ids"] = ["char_roman"]
    elif shot["id"] == "A05":
        shot["character_ids"] = ["char_renaissance"]
    elif shot["id"] == "A06":
        shot["character_ids"] = ["char_victorian"]
    elif shot["id"] == "A07":
        shot["character_ids"] = ["char_wwii_medic"]
    elif shot["id"] == "A08":
        shot["character_ids"] = ["char_2000s_programmer"]
    else:
        shot["character_ids"] = ["char_modern_wearer"]
    shot_objects.append(shot)

project = {
    "schema": "ad-workbench.project.v1",
    "project_id": "athena_90s_ad",
    "title": "雕金镭射雅典娜 · 90秒商品广告片",
    "film_title": "被重新看见的雅典娜",
    "duration_seconds": 90,
    "structure": "18 shots × 5 seconds; no BGM; voiceover text is timing/reference only unless added in post.",
    "global_style": STYLE,
    "negative_prompt": NEG,
    "silent_video_rule": SILENT,
    "product_lock": PRODUCT_LOCK,
    "assets": assets,
    "environment_prompts": environments,
    "character_prompts": characters,
    "storyboard_shots": shot_objects,
    "post_overlay": {
        "keywords": ["智慧", "勇气", "守护"],
        "brand_slate": ["I.N.K. JEWELRY", "一币一神话", "雕金镭射雅典娜古币系列"],
        "note": "建议作为后期字幕/片尾叠字，不建议让视频模型直接生成中文文字。"
    }
}
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(json.dumps(project, ensure_ascii=False, indent=2), encoding='utf-8')
print(out)
