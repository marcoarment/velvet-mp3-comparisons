// One instance per imported file, in a disposable worker. JavaScript copies
// the compressed bytes into input() and receives planar PCM one packet at a time.
use std::{
    cell::RefCell,
    io::{Cursor, ErrorKind},
};
use symphonia::core::{
    audio::SampleBuffer,
    codecs::{DecoderOptions, CODEC_TYPE_AAC, CODEC_TYPE_ALAC, CODEC_TYPE_MP3},
    errors::Error,
    formats::FormatOptions,
    io::MediaSourceStream,
    probe::Hint,
};
use symphonia::default::{get_codecs, get_probe};

thread_local! {
    static DATA: RefCell<Vec<u8>> = const {RefCell::new(Vec::new())};
}

#[no_mangle]
pub extern "C" fn input(len: usize) -> *mut u8 {
    DATA.with_borrow_mut(|data| {
        data.resize(len, 0);
        data.as_mut_ptr()
    })
}

extern "C" {
    fn emit(samples: *const f32, frames: usize, channels: usize, rate: u32);
}

#[no_mangle]
pub extern "C" fn decode() -> bool {
    read(DATA.take()).is_ok()
}

fn read(bytes: Vec<u8>) -> Result<(), Error> {
    let stream = MediaSourceStream::new(Box::new(Cursor::new(bytes)), Default::default());
    let options = FormatOptions {
        enable_gapless: true,
        ..Default::default()
    };
    let mut container = get_probe()
        .format(&Hint::new(), stream, &options, &Default::default())?
        .format;
    let track = container
        .tracks()
        .iter()
        .find(|track| {
            matches!(
                track.codec_params.codec,
                CODEC_TYPE_MP3 | CODEC_TYPE_AAC | CODEC_TYPE_ALAC
            )
        })
        .ok_or(Error::Unsupported("no supported audio track"))?;
    let id = track.id;
    let mut decoder = get_codecs().make(&track.codec_params, &DecoderOptions::default())?;
    loop {
        let packet = match container.next_packet() {
            Ok(packet) => packet,
            Err(Error::IoError(e)) if e.kind() == ErrorKind::UnexpectedEof => break,
            Err(err) => return Err(err),
        };
        if packet.track_id() != id {
            continue;
        }
        let pcm = decoder.decode(&packet)?;
        let spec = *pcm.spec();
        let n = pcm.frames();
        if n == 0 {
            continue;
        }
        if spec.channels.count() > 2 || spec.rate == 0 {
            return Err(Error::Unsupported("unsupported audio format"));
        }
        let mut samples = SampleBuffer::<f32>::new(n as u64, spec);
        samples.copy_planar_ref(pcm);
        // The host copies both planes synchronously before this buffer is freed.
        unsafe {
            emit(
                samples.samples().as_ptr(),
                n,
                spec.channels.count(),
                spec.rate,
            )
        }
    }
    Ok(())
}
