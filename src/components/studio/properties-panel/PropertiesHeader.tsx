import { Trash2 } from 'lucide-react';
import type { PropertiesPanelProps, SelectedItem } from './types';

interface PropertiesHeaderProps {
    selectedItem: SelectedItem;
    onDelete: PropertiesPanelProps['onDelete'];
}

/** Title row with the selected item type/name and the delete button. */
export function PropertiesHeader({
    selectedItem,
    onDelete,
}: PropertiesHeaderProps) {
    return (
        <div className="h-14 flex items-center justify-between px-4 border-b border-[#333]/50 bg-[#121212]">
            <div className="flex flex-col justify-center">
                <h2 className="text-sm font-semibold text-white tracking-wide">
                    Properties
                </h2>
                <span className="text-[10px] text-gray-500 uppercase tracking-wider font-medium">
                    {selectedItem.type} •{' '}
                    {selectedItem.name || selectedItem.id.substring(0, 8)}
                </span>
            </div>
            <div className="flex items-center gap-2">
                <button
                    onClick={() => onDelete(selectedItem.id)}
                    className="p-1.5 hover:bg-red-500/10 text-gray-400 hover:text-red-400 rounded-md transition-colors"
                    title="Delete Item"
                >
                    <Trash2 size={16} />
                </button>
            </div>
        </div>
    );
}
