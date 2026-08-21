import sys, json
import cv2
import mediapipe as mp
from mediapipe.tasks import python as mp_python
from mediapipe.tasks.python import vision

# 用法: python extract_pose.py <video> <out.js> [max_seconds] [target_fps]
video_path = sys.argv[1]
out_path = sys.argv[2]
max_sec = float(sys.argv[3]) if len(sys.argv) > 3 else 15.0
target_fps = float(sys.argv[4]) if len(sys.argv) > 4 else 12.0
MODEL = "vendor/mediapipe/pose_landmarker_full.task"

opts = vision.PoseLandmarkerOptions(
    base_options=mp_python.BaseOptions(model_asset_path=MODEL),
    running_mode=vision.RunningMode.VIDEO,
    num_poses=1,
)
landmarker = vision.PoseLandmarker.create_from_options(opts)

cap = cv2.VideoCapture(video_path)
src_fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
step = max(1, round(src_fps / target_fps))

frames = []
idx = 0
while True:
    ok, frame = cap.read()
    if not ok:
        break
    t = idx / src_fps
    if t > max_sec:
        break
    if idx % step == 0:
        rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
        mp_img = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)
        res = landmarker.detect_for_video(mp_img, int(t * 1000))
        if res.pose_landmarks:
            lms = [{"x": round(p.x, 4), "y": round(p.y, 4),
                    "z": round(p.z, 4)} for p in res.pose_landmarks[0]]
            frames.append({"t": round(t, 3), "landmarks": lms})
    idx += 1
cap.release()

data = {"fps": target_fps, "count": len(frames), "frames": frames}
with open(out_path, "w") as f:
    f.write("window.PREVIZ_POSE_DEMO = ")
    json.dump(data, f, separators=(",", ":"))
    f.write(";\n")
print(f"frames={len(frames)} src_fps={src_fps:.1f} step={step} -> {out_path}")
