// Mirror for Claude, Mac helper: the whole computer's sound (every app: Zoom,
// Teams, Meet in any browser) as 16 kHz 16-bit mono on standard output, for
// meeting captions (meeting_server.js turns it into words with local Whisper).
// Uses Apple's ScreenCaptureKit (macOS 13 or later), sound only; the first start
// asks for "Screen & System Audio Recording" in System Settings.
// Built by the player:  swiftc -O mac_audio.swift -o tools/mirror-audio
//   -framework ScreenCaptureKit -framework CoreMedia -framework AVFoundation
import Foundation
import ScreenCaptureKit
import CoreMedia
import AVFoundation

func say(_ text: String) { FileHandle.standardError.write((text + "\n").data(using: .utf8)!) }

@available(macOS 13.0, *)
final class Catcher: NSObject, SCStreamOutput, SCStreamDelegate {
    let out = FileHandle.standardOutput
    func stream(_ stream: SCStream, didOutputSampleBuffer sample: CMSampleBuffer, of type: SCStreamOutputType) {
        guard type == .audio, CMSampleBufferIsValid(sample) else { return }
        var list = AudioBufferList()
        var block: CMBlockBuffer?
        let status = CMSampleBufferGetAudioBufferListWithRetainedBlockBuffer(
            sample, bufferListSizeNeededOut: nil, bufferListOut: &list,
            bufferListSize: MemoryLayout<AudioBufferList>.size,
            blockBufferAllocator: nil, blockBufferMemoryAllocator: nil, flags: 0, blockBufferOut: &block)
        guard status == noErr, let data = list.mBuffers.mData else { return }
        let count = Int(list.mBuffers.mDataByteSize) / MemoryLayout<Float>.size
        let floats = data.bindMemory(to: Float.self, capacity: count)
        var pcm = Data(count: count * 2)
        pcm.withUnsafeMutableBytes { (raw: UnsafeMutableRawBufferPointer) in
            let shorts = raw.bindMemory(to: Int16.self)
            for i in 0..<count { shorts[i] = Int16(max(-1, min(1, floats[i])) * 32767).littleEndian }
        }
        out.write(pcm)
    }
    func stream(_ stream: SCStream, didStopWithError error: Error) {
        say("stopped: \(error.localizedDescription)")
        exit(2)
    }
}

var running: AnyObject?   // keeps the stream alive
if #available(macOS 13.0, *) {
    let catcher = Catcher()
    Task {
        do {
            let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
            guard let display = content.displays.first else { say("no display found"); exit(1) }
            let filter = SCContentFilter(display: display, excludingWindows: [])
            let config = SCStreamConfiguration()
            config.capturesAudio = true
            config.sampleRate = 16000
            config.channelCount = 1
            config.excludesCurrentProcessAudio = true
            config.width = 2; config.height = 2                       // sound only: the smallest picture
            config.minimumFrameInterval = CMTime(value: 1, timescale: 1)
            let stream = SCStream(filter: filter, configuration: config, delegate: catcher)
            try stream.addStreamOutput(catcher, type: .audio, sampleHandlerQueue: DispatchQueue(label: "mirror.audio"))
            try stream.addStreamOutput(catcher, type: .screen, sampleHandlerQueue: DispatchQueue(label: "mirror.screen"))
            try await stream.startCapture()
            running = stream
            say("capturing")
        } catch {
            say("permission or start failed: \(error.localizedDescription)")
            exit(1)
        }
    }
    dispatchMain()
} else {
    say("needs macOS 13 or later")
    exit(1)
}
