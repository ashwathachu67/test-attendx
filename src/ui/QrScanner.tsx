import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { Text } from '@epam/uui';

export type ScannerProblem = 'denied' | 'no-camera' | 'unsupported' | 'error';

interface QrScannerProps {
    /** Called once with the decoded text; the camera is released right after. */
    onDetect: (text: string) => void;
    /** Camera cannot be used; the caller should fall back to manual entry. */
    onProblem: (problem: ScannerProblem) => void;
}

const MAX_WIDTH = 640;
const SCAN_EVERY_MS = 120;

const classify = (e: unknown): ScannerProblem => {
    const name = (e as { name?: string })?.name;
    if (name === 'NotAllowedError' || name === 'SecurityError') return 'denied';
    if (name === 'NotFoundError' || name === 'OverconstrainedError' || name === 'DevicesNotFoundError') return 'no-camera';
    return 'error';
};

/** Live camera preview that decodes QR codes with jsQR. Always releases the camera on unmount. */
export function QrScanner({ onDetect, onProblem }: QrScannerProps) {
    const videoRef = useRef<HTMLVideoElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const detectRef = useRef(onDetect);
    const problemRef = useRef(onProblem);
    detectRef.current = onDetect;
    problemRef.current = onProblem;
    const [ready, setReady] = useState(false);

    useEffect(() => {
        let cancelled = false;
        let raf = 0;
        let stream: MediaStream | null = null;
        let last = 0;

        const stop = () => {
            cancelAnimationFrame(raf);
            stream?.getTracks().forEach((t) => t.stop());
            stream = null;
        };

        const tick = (time: number) => {
            if (cancelled) return;
            raf = requestAnimationFrame(tick);
            const video = videoRef.current;
            const canvas = canvasRef.current;
            if (!video || !canvas || video.readyState < 2 || time - last < SCAN_EVERY_MS) return;
            last = time;
            const scale = Math.min(1, MAX_WIDTH / video.videoWidth);
            const w = Math.max(1, Math.round(video.videoWidth * scale));
            const h = Math.max(1, Math.round(video.videoHeight * scale));
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (!ctx) return;
            ctx.drawImage(video, 0, 0, w, h);
            const found = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'dontInvert' });
            if (found?.data) {
                cancelled = true;
                stop();
                detectRef.current(found.data);
            }
        };

        (async () => {
            if (!navigator.mediaDevices?.getUserMedia) {
                // Plain http on a non-localhost address has no camera API at all.
                problemRef.current('unsupported');
                return;
            }
            try {
                const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
                if (cancelled) {
                    s.getTracks().forEach((t) => t.stop());
                    return;
                }
                stream = s;
                const video = videoRef.current;
                if (!video) return;
                video.srcObject = s;
                await video.play();
                if (cancelled) return;
                setReady(true);
                raf = requestAnimationFrame(tick);
            } catch (e) {
                if (!cancelled) problemRef.current(classify(e));
            }
        })();

        return () => {
            cancelled = true;
            stop();
        };
    }, []);

    return (
        <div className="scanner">
            <div className="scanner__view">
                <video ref={ videoRef } className="scanner__video" playsInline muted aria-label="Camera preview" />
                <div className="scanner__frame" aria-hidden="true" />
            </div>
            <canvas ref={ canvasRef } hidden />
            <Text size="none" fontSize="14" lineHeight="18" color="secondary" rawProps={ { role: 'status' } }>
                {ready ? 'Point your camera at the QR code. It scans automatically.' : 'Starting the camera...'}
            </Text>
        </div>
    );
}
