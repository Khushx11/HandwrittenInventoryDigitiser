"""Heuristic scan feedback. Recognition results always require human approval."""
import numpy as np
from scipy import ndimage


def assess(image):
    grey = np.asarray(image.convert("L"), dtype=np.float32)
    contrast = float(np.percentile(grey, 95) - np.percentile(grey, 2))
    # Compare strong gradients to the scan's contrast, so dim ink alone does not imply blur.
    dx = np.diff(grey, axis=1, prepend=grey[:, :1])
    dy = np.diff(grey, axis=0, prepend=grey[:1])
    magnitude = np.hypot(dx, dy)
    sharpness = float(np.percentile(magnitude, 99.5) / max(contrast, 1))
    light = ndimage.gaussian_filter(grey[::8, ::8], 7)
    unevenness = float(np.percentile(light, 95) - np.percentile(light, 5))
    warnings = []
    if contrast < 70:
        warnings.append("Low contrast. Check faint strokes against the source crop.")
    if sharpness < 0.39:
        warnings.append("Soft edges detected. Consider retaking the photo in focus.")
    if unevenness > 50:
        warnings.append("Uneven lighting detected. Check the darker cells or retake the photo.")
    if min(image.size) < 450:
        warnings.append("Small image. Use the original scan or a closer photo.")
    return {"warnings": warnings, "contrast": round(contrast, 2),
            "edge_sharpness": round(sharpness, 3), "lighting_range": round(unevenness, 2)}


def preflight(image):
    """Advisory image checks before any recognition or sheet is saved."""
    from .grid import detect, skew_angle

    sample = image.copy()
    sample.thumbnail((1100, 1100))
    result = assess(sample)
    warnings = [warning for warning in result["warnings"] if not warning.startswith("Small image.")]
    if min(image.size) < 450:
        warnings.append("Low resolution. Use the original scan or a closer photo.")
    grey = np.asarray(sample.convert("L"))
    h, w = grey.shape
    edges = (grey[:3, :], grey[-3:, :], grey[:, :3], grey[:, -3:])
    if any(np.mean(edge < 145) > .12 for edge in edges):
        warnings.append("Possible cropped page edge. Check that both columns and the total row are visible.")
    angle = skew_angle(sample)
    if abs(angle) >= 6:
        warnings.append("This looks skewed. Flatten the sheet or mark all four corners before extraction.")
    else:
        try:
            detect(sample)
        except ValueError:
            warnings.append("Grid alignment is uncertain. If this looks skewed, mark the four page corners.")
    return {"width": image.width, "height": image.height, "warnings": warnings}
