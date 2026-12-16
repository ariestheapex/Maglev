use lofty::config::WriteOptions;
use lofty::file::{AudioFile, TaggedFileExt, FileType};
use lofty::probe::Probe;
use lofty::tag::{ItemKey, Tag, TagType};
use std::path::Path;

pub fn edit_flac(
    path: &Path,
    fields: &[(String, String)],
) -> Result<(), Box<dyn std::error::Error>> {
    let mut audio = Probe::open(path)?
        .guess_file_type()?.read()?;

    if audio.file_type() != FileType::Flac {
        return Err("Not a FLAC file".into());
    }

    if audio.tag(TagType::VorbisComments).is_none() {
        audio.insert_tag(Tag::new(TagType::VorbisComments));
    }

    let tag = audio.tag_mut(TagType::VorbisComments)
        .ok_or("Missing FLAC tag")?;

    use lofty::picture::{Picture, PictureType, MimeType};

    for (key, value) in fields {
        if key == "artworkRemove" {
            tag.remove_picture_type(PictureType::CoverFront);
            continue;
        }

        if key == "artworkPath" {
            let mut image = std::fs::File::open(value)?;
            if image.metadata()?.len() > 5 * 1024 * 1024 {
                return Err("Artwork exceeds 5 MB".into());
            }

            let mut picture = Picture::from_reader(&mut image)?;

            if !matches!(picture.mime_type(),
                Some(MimeType::Jpeg) | Some(MimeType::Png)) {
                return Err("Unsupported artwork format".into());
            }

            picture.set_pic_type(PictureType::CoverFront);
            tag.remove_picture_type(PictureType::CoverFront);
            tag.push_picture(picture);
            continue;
        }

        let field = match key.as_str() {
            "title" => ItemKey::TrackTitle,
            "artist" => ItemKey::TrackArtist,
            "album" => ItemKey::AlbumTitle,
            "albumArtist" => ItemKey::AlbumArtist,
            "genre" => ItemKey::Genre,
            "track" => ItemKey::TrackNumber,
            "disc" => ItemKey::DiscNumber,
            "year" => ItemKey::Year,
            _ => return Err("Unsupported metadata field".into()),
        };

        if value.is_empty() {
            tag.remove_key(field);
        } else if !tag.insert_text(field, value.clone()) {
            return Err("Invalid metadata value".into());
        }
    }

    audio.save_to_path(path, WriteOptions::default())?;
    Ok(())
}
