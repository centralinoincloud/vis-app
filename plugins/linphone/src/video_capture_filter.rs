use std::ffi::CStr;
use std::os::raw::c_char;
use std::sync::atomic::{AtomicU8, Ordering};
use std::sync::mpsc::{self, SyncSender};
use std::thread;

use crate::desktop::ffi;
use crate::models::{VideoFrame, VideoFrameSource};

static FRAME_CALLBACK: std::sync::OnceLock<Box<dyn Fn(VideoFrame) + Send + Sync>> = std::sync::OnceLock::new();
static REMOTE_SENDER: std::sync::OnceLock<SyncSender<VideoFrame>> = std::sync::OnceLock::new();
static PREVIEW_SENDER: std::sync::OnceLock<SyncSender<VideoFrame>> = std::sync::OnceLock::new();

fn init_frame_processor() {
    
    let (remote_tx, remote_rx) = mpsc::sync_channel::<VideoFrame>(2);
    
    let (preview_tx, preview_rx) = mpsc::sync_channel::<VideoFrame>(2);

    let _ = REMOTE_SENDER.set(remote_tx);
    
    let _ = PREVIEW_SENDER.set(preview_tx);

    thread::spawn(move || {
        
        while let Ok(frame) = remote_rx.recv() {
            
            if let Some(callback) = FRAME_CALLBACK.get() {
                callback(frame);
            }
        }
    });
    
    thread::spawn(move || {
        
        while let Ok(frame) = preview_rx.recv() {
            
            if let Some(callback) = FRAME_CALLBACK.get() {
                callback(frame);
            }
        }
    });
}

static PIN_SOURCE_CACHE: [AtomicU8; 2] = [AtomicU8::new(0), AtomicU8::new(0)];

pub fn set_frame_callback<F>(callback: F) where F: Fn(VideoFrame) + Send + Sync + 'static {
    
    let _ = FRAME_CALLBACK.set(Box::new(callback));
    
    init_frame_processor();
}

unsafe fn determine_source(input: *mut ffi::MSQueue) -> VideoFrameSource {

    let mut current_queue = input;

    for _ in 0..100 {

        if current_queue.is_null() {
            break;
        }

        let prev_filter = (*current_queue).prev.filter;

        if prev_filter.is_null() {
            break;
        }

        let desc = (*prev_filter).desc;

        if !desc.is_null() && !(*desc).name.is_null() {
            
            let name = CStr::from_ptr((*desc).name);
            
            if name.to_bytes() == b"MSRtpRecv" {
                return VideoFrameSource::Remote;
            }
        }

        let prev_inputs = (*prev_filter).inputs;

        if prev_inputs.is_null() {
            break;
        }

        current_queue = *prev_inputs.add(0);
    }

    VideoFrameSource::Preview
}

#[inline]
unsafe fn get_cached_source(pin: usize, input: *mut ffi::MSQueue) -> VideoFrameSource {

    let cached = PIN_SOURCE_CACHE[pin].load(Ordering::Relaxed);

    if cached != 0 {
        return if cached == 2 { VideoFrameSource::Remote } else { VideoFrameSource::Preview };
    }

    let source = determine_source(input);
    
    let value = if matches!(source, VideoFrameSource::Remote) { 2 } else { 1 };
    
    PIN_SOURCE_CACHE[pin].store(value, Ordering::Relaxed);

    source
}

unsafe extern "C" fn frame_capture_init(_f: *mut ffi::MSFilter) {}

unsafe extern "C" fn frame_capture_uninit(_f: *mut ffi::MSFilter) {}

unsafe extern "C" fn frame_capture_process(f: *mut ffi::MSFilter) {

    let inputs = (*f).inputs;

    if inputs.is_null() {
        return;
    }

    for pin in 0..2 {

        let input = *inputs.add(pin);

        if input.is_null() {
            continue;
        }

        let source = get_cached_source(pin, input);

        let sender = match source {
            VideoFrameSource::Remote => REMOTE_SENDER.get(),
            VideoFrameSource::Preview => PREVIEW_SENDER.get(),
        };

        let sender = match sender {
            Some(s) => s,
            None => continue,
        };

        loop {

            let msg = ffi::getq(&mut (*input).q);

            if msg.is_null() {
                break;
            }

            let mut pic: ffi::MSPicture = std::mem::zeroed();

            let ret = ffi::ms_yuv_buf_init_from_mblk(&mut pic, msg);

            if ret == 0 && pic.w > 0 && pic.h > 0 {

                let data_ptr = (*msg).b_rptr;
                
                let data_end = (*msg).b_wptr;

                if !data_ptr.is_null() && !data_end.is_null() && data_end > data_ptr {

                    let size = data_end.offset_from(data_ptr) as usize;

                    if size > 0 {

                        let data = std::slice::from_raw_parts(data_ptr, size).to_vec();

                        let frame = VideoFrame {
                            data,
                            width: pic.w as u32,
                            height: pic.h as u32,
                            source,
                        };

                        let _ = sender.try_send(frame);
                    }
                }
            }

            ffi::freemsg(msg);
        }
    }
}

static FILTER_NAME: &[u8] = b"MSFrameCapture\0";

static FILTER_TEXT: &[u8] = b"A filter that captures video frames\0";

static mut FRAME_CAPTURE_DESC: ffi::MSFilterDesc = ffi::MSFilterDesc {
    id: ffi::MSFilterId::MS_FILTER_PLUGIN_ID,
    name: std::ptr::null(),
    text: std::ptr::null(),
    category: ffi::MSFilterCategory::MS_FILTER_OTHER,
    enc_fmt: std::ptr::null(),
    ninputs: 2,
    noutputs: 0,
    init: None,
    preprocess: None,
    process: None,
    postprocess: None,
    uninit: None,
    methods: std::ptr::null_mut(),
    flags: 0,
};

pub unsafe fn register_frame_capture_filter(core: *mut ffi::LinphoneCore) {

    FRAME_CAPTURE_DESC.name = FILTER_NAME.as_ptr() as *const c_char;
    FRAME_CAPTURE_DESC.text = FILTER_TEXT.as_ptr() as *const c_char;
    FRAME_CAPTURE_DESC.init = Some(frame_capture_init);
    FRAME_CAPTURE_DESC.process = Some(frame_capture_process);
    FRAME_CAPTURE_DESC.uninit = Some(frame_capture_uninit);
    FRAME_CAPTURE_DESC.methods = std::ptr::null_mut();

    let factory = ffi::linphone_core_get_ms_factory(core);
    
    if !factory.is_null() {
        
        ffi::ms_factory_register_filter(
            factory,
            &mut FRAME_CAPTURE_DESC as *mut _,
        );
    }
}
