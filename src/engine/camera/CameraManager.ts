export type CameraResolution = '640x480' | '1280x720';

export interface CameraResult {
  stream: MediaStream;
  width: number;
  height: number;
}

export class CameraManager {
  private stream: MediaStream | null = null;
  private videoElement: HTMLVideoElement | null = null;

  public async start(
    video: HTMLVideoElement,
    resolution: CameraResolution = '640x480'
  ): Promise<CameraResult> {
    this.stop();

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Webcam API is not supported in this browser environment.');
    }

    const [idealWidth, idealHeight] =
      resolution === '1280x720' ? [1280, 720] : [640, 480];

    const constraints: MediaStreamConstraints = {
      video: {
        width: { ideal: idealWidth },
        height: { ideal: idealHeight },
        frameRate: { ideal: 30, max: 60 },
        facingMode: 'user',
      },
      audio: false,
    };

    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    this.stream = stream;
    this.videoElement = video;

    video.srcObject = stream;
    video.playsInline = true;
    video.muted = true;

    await new Promise<void>((resolve, reject) => {
      const onLoaded = () => {
        video.removeEventListener('loadedmetadata', onLoaded);
        video.removeEventListener('error', onError);
        video
          .play()
          .then(() => resolve())
          .catch(reject);
      };
      const onError = () => {
        video.removeEventListener('loadedmetadata', onLoaded);
        video.removeEventListener('error', onError);
        reject(new Error('Failed to initialize webcam video stream.'));
      };
      if (video.readyState >= 1) {
        onLoaded();
      } else {
        video.addEventListener('loadedmetadata', onLoaded);
        video.addEventListener('error', onError);
      }
    });

    return {
      stream,
      width: video.videoWidth || idealWidth,
      height: video.videoHeight || idealHeight,
    };
  }

  public stop(): void {
    if (this.stream) {
      this.stream.getTracks().forEach((track) => track.stop());
      this.stream = null;
    }
    if (this.videoElement) {
      this.videoElement.srcObject = null;
      this.videoElement = null;
    }
  }

  public isActive(): boolean {
    return (
      this.stream !== null &&
      this.stream.getVideoTracks().some((t) => t.readyState === 'live')
    );
  }

  public getStream(): MediaStream | null {
    return this.stream;
  }
}
