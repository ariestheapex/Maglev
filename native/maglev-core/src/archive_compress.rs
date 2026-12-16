use std::fs::{self, OpenOptions};
use std::path::Path;

pub fn compress_archive(
    source: &Path,
    destination: &Path,
) -> Result<(), Box<dyn std::error::Error>> {
    let metadata = fs::symlink_metadata(source)?;

    if !metadata.is_file() {
        return Err("Only regular files are supported".into());
    }

    if metadata.len() > 2 * 1024 * 1024 * 1024 {
        return Err("Source exceeds compression limit".into());
    }

    let output = OpenOptions::new()
        .write(true)
        .read(true)
        .create_new(true)
        .open(destination)?;

    match sevenz_rust2::compress(source, output) {
        Ok(_) => Ok(()),
        Err(e) => {
            fs::remove_file(destination)?;
            Err(e.into())
        }
    }
}
