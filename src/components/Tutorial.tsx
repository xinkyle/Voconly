import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { driver, type Driver } from 'driver.js';
import 'driver.js/dist/driver.css';

interface TutorialProps {
  onComplete: () => void;
}

// Custom styles for driver.js to match Voconly design
const customStyles = `
  .driver-overlay {
    background-color: rgba(0, 0, 0, 0.5);
  }
  .driver-popover {
    background: white;
    border-radius: 16px;
    box-shadow: 0 12px 40px rgba(0, 0, 0, 0.2);
    padding: 24px;
    max-width: 340px;
  }
  .driver-popover-title {
    font-size: 18px;
    font-weight: 600;
    color: #1a1a1a;
    margin-bottom: 10px;
  }
  .driver-popover-description {
    font-size: 14px;
    color: #666;
    line-height: 1.6;
    margin-bottom: 16px;
  }
  .driver-popover-progress-text {
    font-size: 12px;
    color: #999;
    margin-bottom: 12px;
  }
  .driver-popover-navigation-btns {
    gap: 10px;
    display: flex;
    justify-content: flex-end;
  }
  .driver-popover-prev-btn {
    background: transparent;
    border: 1px solid #d1d5db;
    border-radius: 8px;
    padding: 8px 18px;
    font-size: 14px;
    font-weight: 500;
    color: #6b7280;
    cursor: pointer;
    transition: all 0.2s ease;
  }
  .driver-popover-prev-btn:hover {
    background: #f3f4f6;
    border-color: #9ca3af;
    color: #374151;
  }
  .driver-popover-next-btn {
    background: #1f2937;
    border: none;
    border-radius: 8px;
    padding: 8px 20px;
    font-size: 14px;
    font-weight: 500;
    color: white;
    cursor: pointer;
    transition: all 0.2s ease;
    box-shadow: 0 2px 8px rgba(31, 41, 55, 0.3);
  }
  .driver-popover-next-btn:hover {
    background: #111827;
    box-shadow: 0 4px 12px rgba(31, 41, 55, 0.4);
    transform: translateY(-1px);
  }
  .driver-popover-close-btn {
    position: absolute;
    top: 12px;
    right: 12px;
    width: auto;
    height: auto;
    padding: 4px 10px;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 6px;
    color: #6b7280;
    font-size: 13px;
    font-weight: 500;
    background: transparent;
    border: 1px solid #e5e7eb;
    transition: all 0.2s ease;
  }
  .driver-popover-close-btn:hover {
    background: #f3f4f6;
    color: #374151;
    border-color: #d1d5db;
  }
  /* 隐藏默认的 X 图标 */
  .driver-popover-close-btn svg {
    display: none;
  }
  .driver-popover-footer {
    padding-top: 12px;
    border-top: 1px solid #f3f4f6;
  }
`;

export function Tutorial({ onComplete }: TutorialProps) {
  const { t } = useTranslation();
  const driverRef = useRef<Driver | null>(null);

  useEffect(() => {
    const tutorialSteps = [
      {
        element: '#asr-model-button',
        popover: {
          title: t('tutorial.steps.asr.title'),
          description: t('tutorial.steps.asr.description'),
          side: 'bottom' as const,
        },
      },
      {
        element: '#llm-config-button',
        popover: {
          title: t('tutorial.steps.llm.title'),
          description: t('tutorial.steps.llm.description'),
          side: 'bottom' as const,
        },
      },
      {
        element: '#scene-cards-area',
        popover: {
          title: t('tutorial.steps.scenes.title'),
          description: t('tutorial.steps.scenes.description'),
          side: 'top' as const,
        },
      },
    ];

    // Inject custom styles
    const styleElement = document.createElement('style');
    styleElement.textContent = customStyles;
    document.head.appendChild(styleElement);

    // Create driver instance
    const driverInstance = driver({
      showProgress: true,
      allowClose: false,
      showButtons: ['next', 'previous'],
      nextBtnText: t('tutorial.next'),
      prevBtnText: t('tutorial.prev'),
      doneBtnText: t('tutorial.done'),
      overlayColor: 'rgba(0, 0, 0, 0.5)',
      steps: tutorialSteps,
      onPopoverRender: (popover) => {
        // 创建跳过按钮
        const skipBtn = document.createElement('button');
        skipBtn.textContent = t('tutorial.skip');
        skipBtn.style.cssText = `
          position: absolute;
          top: 12px;
          right: 12px;
          padding: 4px 10px;
          font-size: 13px;
          font-weight: 500;
          color: #6b7280;
          background: transparent;
          border: 1px solid #e5e7eb;
          border-radius: 6px;
          cursor: pointer;
          transition: all 0.2s ease;
        `;
        skipBtn.onmouseenter = () => {
          skipBtn.style.background = '#f3f4f6';
          skipBtn.style.color = '#374151';
        };
        skipBtn.onmouseleave = () => {
          skipBtn.style.background = 'transparent';
          skipBtn.style.color = '#6b7280';
        };
        skipBtn.onclick = () => {
          onComplete();
          driverInstance.destroy();
        };
        popover.wrapper.appendChild(skipBtn);
      },
      onDestroyStarted: () => {
        // Call onComplete to save config and close tutorial
        onComplete();
        driverInstance.destroy();
      },
    });

    driverRef.current = driverInstance;

    // Start after delay to let UI settle
    const timer = setTimeout(() => {
      driverInstance.drive();
    }, 500);

    return () => {
      clearTimeout(timer);
      if (driverRef.current) {
        driverRef.current.destroy();
      }
      document.head.removeChild(styleElement);
    };
  }, [onComplete, t]);

  return null;
}