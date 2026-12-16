use sevenz_rust2::{ArchiveReader, Password, Error};
use std::fs::{self, OpenOptions};
use std::io::{self, Read};
use std::path::{Path, PathBuf};

fn safe_path(name: &str) -> Result<PathBuf, Error> {
    let name = name.trim_end_matches('/');
    if name.is_empty() || name.contains('\\')
        || name.contains(':') || name.contains('\0')
        || name.split('/').any(|p|
            p.is_empty() || p == "." || p == "..")
    {
        return Err(Error::from(io::Error::other("Unsafe archive path")));
    }
    Ok(PathBuf::from(name))
}

pub fn extract_archive(
    source: &Path,
    destination: &Path,
    password: &str,
) -> Result<(), Box<dyn std::error::Error>> {
    const LIMIT: u64 = 2 * 1024 * 1024 * 1024;

    let mut reader = ArchiveReader::open(
        source, Password::from(password)
    )?;

    let archive = reader.archive();
    if archive.files.len() > 10000 {
        return Err("Archive entry limit exceeded".into());
    }

    let mut declared = 0u64;
    for entry in &archive.files {
        safe_path(entry.name())?;
        declared = declared.checked_add(entry.size())
            .ok_or("Archive size overflow")?;
        if declared > LIMIT {
            return Err("Archive exceeds extraction limit".into());
        }
    }

    fs::create_dir(destination)?;

    let mut remaining = LIMIT;

    let result = reader.for_each_entries(|entry, input| {
        let target = destination.join(safe_path(entry.name())?);

        if entry.is_directory() {
            fs::create_dir_all(&target)
                .map_err(|e| Error::from(io::Error::other(e.to_string())))?;
        } else {
            if let Some(parent) = target.parent() {
                fs::create_dir_all(parent)
                    .map_err(|e| Error::from(io::Error::other(e.to_string())))?;
            }

            let mut output = OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&target)
                .map_err(|e| Error::from(io::Error::other(e.to_string())))?;

            let cap = remaining.min(entry.size());
            let written = io::copy(
                &mut input.take(cap + 1), &mut output
            ).map_err(|e| Error::from(io::Error::other(e.to_string())))?;

            if written > cap || written != entry.size() {
                return Err(Error::from(io::Error::other("Invalid extraction size")));
            }

            remaining -= written;
        }
        Ok(true)
    });

    if let Err(e) = result {
        fs::remove_dir_all(destination)?;
        return Err(e.into());
    }

    Ok(())
}
