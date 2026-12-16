use std::fs::{self, File, OpenOptions};
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use serde_json::{json, Value};
use zip::{ZipArchive, ZipWriter};
use zip::write::SimpleFileOptions;

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
const LIMIT: u64 = 2 * 1024 * 1024 * 1024;

fn safe_name(name: &str) -> Result<PathBuf> {
    let name = name.trim_end_matches('/');
    if name.is_empty() || name.contains('\\')
        || name.contains(':') || name.contains('\0')
        || name.split('/').any(|p|
            p.is_empty() || p == "." || p == "..")
    {
        return Err("Unsafe ZIP path".into());
    }
    Ok(PathBuf::from(name))
}

pub fn inspect_zip(source: &Path) -> Result<Value> {
    let mut zip = ZipArchive::new(File::open(source)?)?;
    if zip.len() > 10000 {
        return Err("Too many archive entries".into());
    }

    let mut entries = Vec::new();
    let mut total = 0u64;

    for i in 0..zip.len() {
        let entry = zip.by_index(i)?;
        total = total.checked_add(entry.size())
            .ok_or("Archive size overflow")?;

        entries.push(json!({
            "name": entry.name(),
            "size": entry.size(),
            "directory": entry.is_dir()
        }));
    }

    Ok(json!({
        "format": "zip",
        "entryCount": entries.len(),
        "totalSize": total,
        "entries": entries
    }))
}

pub fn extract_zip(source: &Path, dest: &Path) -> Result<()> {
    let mut zip = ZipArchive::new(File::open(source)?)?;

    if zip.len() > 10000 {
        return Err("Too many archive entries".into());
    }

    fs::create_dir(dest)?;

    let result = (|| -> Result<()> {
        let mut remaining = LIMIT;

        for i in 0..zip.len() {
            let mut entry = zip.by_index(i)?;
            let target = dest.join(safe_name(entry.name())?);

            if entry.unix_mode().map_or(false, |m|
                m & 0o170000 == 0o120000) {
                return Err("Symbolic links are unsupported".into());
            }

            if entry.size() > remaining {
                return Err("Extraction limit exceeded".into());
            }

            if entry.is_dir() {
                fs::create_dir_all(target)?;
                continue;
            }

            if let Some(parent) = target.parent() {
                fs::create_dir_all(parent)?;
            }

            let mut output = OpenOptions::new()
                .write(true).create_new(true).open(target)?;

            let expected = entry.size();
            let written = io::copy(
                &mut (&mut entry).take(expected + 1),
                &mut output
            )?;

            if written != expected {
                return Err("Invalid extracted size".into());
            }

            remaining -= written;
        }
        Ok(())
    })();

    if result.is_err() {
        fs::remove_dir_all(dest)?;
    }

    result
}

pub fn compress_zip(source: &Path, dest: &Path) -> Result<()> {
    let meta = fs::symlink_metadata(source)?;
    if !meta.is_file() || meta.len() > LIMIT {
        return Err("Unsupported source file".into());
    }

    let name = source.file_name()
        .and_then(|n| n.to_str())
        .ok_or("Invalid filename")?;

    safe_name(name)?;

    let output = OpenOptions::new()
        .write(true).read(true)
        .create_new(true).open(dest)?;

    let result = (|| -> Result<()> {
        let mut writer = ZipWriter::new(output);
        let options = SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated);

        writer.start_file(name, options)?;
        let written = io::copy(
            &mut File::open(source)?.take(LIMIT + 1),
            &mut writer
        )?;
        if written > LIMIT {
            return Err("Compression limit exceeded".into());
        }
        writer.finish()?;
        Ok(())
    })();

    if result.is_err() {
        fs::remove_file(dest)?;
    }

    result
}
