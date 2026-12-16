use std::fs::{self, OpenOptions};
use std::path::Path;

pub fn compress_archive(
    source: &Path,
    destination: &Path,
    password: &str,
) -> Result<(), Box<dyn std::error::Error>> {
    let mut total = 0u64;
    let mut count = 0usize;
    validate_source(source, &mut total, &mut count, 0)?;

    let root = fs::canonicalize(source)?;
    let parent = fs::canonicalize(
        destination.parent().ok_or("Missing destination parent")?
    )?;

    if root.is_dir() && parent.starts_with(&root) {
        return Err("Archive cannot be created inside source folder".into());
    }

    let output = OpenOptions::new()
        .write(true)
        .read(true)
        .create_new(true)
        .open(destination)?;

    let result = if password.is_empty() {
        sevenz_rust2::compress(source, output)
    } else {
        sevenz_rust2::compress_encrypted(
            source, output, password.into()
        )
    };

    match result {
        Ok(_) => Ok(()),
        Err(e) => {
            fs::remove_file(destination)?;
            Err(e.into())
        }
    }
}

fn validate_source(
    path: &Path,
    total: &mut u64,
    count: &mut usize,
    depth: usize,
) -> Result<(), Box<dyn std::error::Error>> {
    if depth > 64 {
        return Err("Folder nesting limit exceeded".into());
    }

    *count += 1;
    if *count > 10000 {
        return Err("Archive entry limit exceeded".into());
    }

    let meta = fs::symlink_metadata(path)?;

    if meta.file_type().is_symlink() {
        return Err("Symbolic links are not supported".into());
    }

    if meta.is_dir() {
        for entry in fs::read_dir(path)? {
            validate_source(
                &entry?.path(), total, count, depth + 1
            )?;
        }
    } else if meta.is_file() {
        *total = total.checked_add(meta.len())
            .ok_or("Source size overflow")?;

        if *total > 2 * 1024 * 1024 * 1024 {
            return Err("Source exceeds compression limit".into());
        }
    } else {
        return Err("Unsupported file type".into());
    }

    Ok(())
}
