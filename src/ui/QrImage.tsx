import React, { forwardRef } from 'react';
import { QRCodeCanvas, QRCodeSVG } from 'qrcode.react';

interface QrImageProps {
    value: string;
    size?: number;
    label: string;
    /** Dim the code (stopped / expired sessions). */
    inactive?: boolean;
}

/** Scannable QR code. White quiet zone is built in so it reads in dark themes too. */
export function QrImage({ value, size = 280, label, inactive }: QrImageProps) {
    return (
        <div className={ `qr-frame${inactive ? ' qr-frame--inactive' : ''}` } role="img" aria-label={ label }>
            <QRCodeSVG value={ value } size={ size } level="M" marginSize={ 2 } bgColor="#ffffff" fgColor="#000000" />
        </div>
    );
}

/** Off-screen canvas used to export the same code as a PNG. */
export const QrCanvas = forwardRef<HTMLCanvasElement, { value: string; size?: number }>(({ value, size = 720 }, ref) => (
    <QRCodeCanvas ref={ ref } value={ value } size={ size } level="M" marginSize={ 4 } bgColor="#ffffff" fgColor="#000000" style={ { display: 'none' } } />
));
QrCanvas.displayName = 'QrCanvas';
