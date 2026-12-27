// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @title VramnestRegistry
/// @notice A public record of model files. Anyone can record the SHA-256 of a file they made (a GGUF, an
///         adapter, a merged model) together with its training card: a small JSON text naming the base
///         model, the SHA-256 of the training text, the settings and the losses. The card is kept in the
///         event log; its SHA-256 is checked here and stored.
///
///         One record per (file, publisher): several people can vouch for the same file, nobody can take
///         a file away from someone else, and nothing can be edited or removed.
///
///         No owner, no admin, no upgrade, no fees. The contract holds no funds and cannot receive any.
contract VramnestRegistry {
    struct Record {
        uint64 time;     // block timestamp when recorded
        uint64 index;    // position in the publication order, from 0
        bytes32 card;    // SHA-256 of the card text
        bytes32 parent;  // SHA-256 of the file this one was made from (base model or earlier release), or zero
    }

    uint256 public constant MAX_NAME = 80;
    uint256 public constant MAX_CARD = 8192;

    struct Key {
        bytes32 file;
        address publisher;
    }

    mapping(bytes32 => mapping(address => Record)) private _records;
    mapping(bytes32 => address[]) private _publishers;
    Key[] private _order;

    event Published(
        bytes32 indexed file,
        address indexed publisher,
        bytes32 indexed parent,
        uint256 index,
        bytes32 card,
        string name,
        string cardText
    );

    error ZeroFile();
    error SelfParent();
    error AlreadyPublished();
    error BadName();
    error BadCard();

    /// @notice Records `file` for the caller.
    /// @param file     SHA-256 of the model file's bytes
    /// @param parent   SHA-256 of the file it was made from, or zero
    /// @param name     short human name, 1 to 80 bytes, for example "nest-tuned-q8_0.gguf"
    /// @param cardText the training card, a JSON text of 2 to 8192 bytes; its SHA-256 is stored
    /// @return index   position of this record in the publication order
    function publish(bytes32 file, bytes32 parent, string calldata name, string calldata cardText)
        external
        returns (uint256 index)
    {
        if (file == bytes32(0)) revert ZeroFile();
        if (parent == file) revert SelfParent();
        if (_records[file][msg.sender].time != 0) revert AlreadyPublished();
        uint256 n = bytes(name).length;
        if (n == 0 || n > MAX_NAME) revert BadName();
        uint256 c = bytes(cardText).length;
        if (c < 2 || c > MAX_CARD) revert BadCard();

        bytes32 card = sha256(bytes(cardText));
        index = _order.length;
        _records[file][msg.sender] = Record(uint64(block.timestamp), uint64(index), card, parent);
        _publishers[file].push(msg.sender);
        _order.push(Key(file, msg.sender));
        emit Published(file, msg.sender, parent, index, card, name, cardText);
    }

    /// @notice The record of `file` by `publisher`; `time` is zero when there is none.
    function record(bytes32 file, address publisher) external view returns (Record memory) {
        return _records[file][publisher];
    }

    /// @notice How many publishers recorded `file`.
    function publisherCount(bytes32 file) external view returns (uint256) {
        return _publishers[file].length;
    }

    /// @notice Publishers of `file`, oldest first, `count` of them from `start`.
    function publishers(bytes32 file, uint256 start, uint256 count) external view returns (address[] memory out) {
        address[] storage all = _publishers[file];
        out = new address[](_slice(all.length, start, count));
        for (uint256 i; i < out.length; ++i) out[i] = all[start + i];
    }

    /// @notice Number of records, all files and publishers.
    function total() external view returns (uint256) {
        return _order.length;
    }

    /// @notice Records in publication order, `count` of them from `start`.
    function list(uint256 start, uint256 count) external view returns (Key[] memory out) {
        out = new Key[](_slice(_order.length, start, count));
        for (uint256 i; i < out.length; ++i) out[i] = _order[start + i];
    }

    function _slice(uint256 len, uint256 start, uint256 count) private pure returns (uint256) {
        if (start >= len) return 0;
        uint256 left = len - start;
        return count < left ? count : left;
    }
}
