"""Isolated media decoder; no network protocols, video decoding or model downloads."""

import sys
import wave


def normalize(source, destination):
    import av

    samples = 0
    with av.open(source, options={"protocol_whitelist": "file,pipe"}) as media:
        if not media.streams.audio:
            raise ValueError("В записи нет звука")
        if media.duration and media.duration / av.time_base > 601:
            raise ValueError("Запись длиннее 10 минут")
        convert = av.AudioResampler(format="s16", layout="mono", rate=16000)
        with wave.open(str(destination), "wb") as output:
            output.setnchannels(1)
            output.setsampwidth(2)
            output.setframerate(16000)

            def write(frames):
                nonlocal samples
                for frame in frames:
                    samples += frame.samples
                    if samples > 600 * 16000:
                        raise ValueError("Запись длиннее 10 минут")
                    output.writeframes(frame.to_ndarray().tobytes())

            for frame in media.decode(audio=0):
                write(convert.resample(frame))
            write(convert.resample(None))
    if not samples:
        raise ValueError("В записи нет звука")


if __name__ == "__main__":
    normalize(sys.argv[1], sys.argv[2])
